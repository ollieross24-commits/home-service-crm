import { describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import {
  CUSTOMER_REFERENCES,
  addAddress,
  createCustomer,
  deleteCustomer,
  getCustomerProfile,
  listCustomers,
  mergeCustomers,
  setCustomerArchived,
} from "@/server/domain/customers";
import { convertLead, createLead, importLeadsCsv, leadFunnel, listLeads, listStages, moveLeadStage } from "@/server/domain/leads";
import { upsertCustomField } from "@/server/domain/custom-fields";
import { addMember, createOrgWithOwner } from "../support/factories";

describe("customers", () => {
  it("creates a customer with a primary address and finds them by phone digits or street", async () => {
    const { actor } = await createOrgWithOwner();
    const res = await createCustomer(actor, {
      firstName: "Jane",
      lastName: "Smith",
      phone: "(902) 555-0142",
      email: "Jane@Example.com",
      tags: "vip, Windows",
      address: { line1: "44 Queen St", city: "Charlottetown", province: "pe", postalCode: "c1a4a1" },
    });
    expect(res.ok).toBe(true);
    const list = await listCustomers(actor, { q: "5550142" });
    expect(list.rows).toHaveLength(1);
    expect(list.rows[0].displayName).toBe("Jane Smith");
    expect(list.rows[0].tags).toEqual(["vip", "windows"]);
    expect((await listCustomers(actor, { q: "queen" })).rows).toHaveLength(1);
    if (!res.ok) return;
    const p = await getCustomerProfile(actor, res.data.id);
    if (p.mergedIntoId !== null) throw new Error();
    expect(p.customer.email).toBe("jane@example.com");
    expect(p.addresses[0].postalCode).toBe("C1A 4A1");
    expect(p.addresses[0].province).toBe("PE");
    expect(p.addresses[0].isPrimary).toBe(true);
  });

  it("blocks likely duplicates unless confirmed", async () => {
    const { actor } = await createOrgWithOwner();
    await createCustomer(actor, { firstName: "A", phone: "902-555-0100" });
    const dup = await createCustomer(actor, { firstName: "B", phone: "+1 (902) 555 0100" });
    expect(dup.ok).toBe(false);
    if (!dup.ok) expect(dup.error.code).toBe("CONFLICT");
    const forced = await createCustomer(actor, { firstName: "B", phone: "+1 (902) 555 0100", allowDuplicate: true });
    expect(forced.ok).toBe(true);
  });

  it("requires a name or company", async () => {
    const { actor } = await createOrgWithOwner();
    const res = await createCustomer(actor, { email: "x@example.com" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.fieldErrors?.firstName).toBeTruthy();
  });

  it("validates custom fields", async () => {
    const { actor } = await createOrgWithOwner();
    await upsertCustomField(actor, { entity: "customer", label: "Gate code", type: "text", required: true });
    const bad = await createCustomer(actor, { firstName: "No Code" });
    expect(bad.ok).toBe(false);
    const good = await createCustomer(actor, { firstName: "Has Code", customFields: { gate_code: "1234", unknown: "dropped" } });
    expect(good.ok).toBe(true);
    if (!good.ok) return;
    const p = await getCustomerProfile(actor, good.data.id);
    if (p.mergedIntoId !== null) throw new Error();
    expect(p.customer.customFields).toEqual({ gate_code: "1234" });
  });

  it("merges duplicates: addresses and history move to the kept customer", async () => {
    const { actor } = await createOrgWithOwner();
    const a = await createCustomer(actor, { firstName: "Keep", email: "keep@example.com", tags: ["a"], address: { line1: "1 First St" } });
    const b = await createCustomer(actor, { firstName: "Dupe", phone: "9025550199", tags: ["b"], address: { line1: "2 Second St" }, allowDuplicate: true });
    if (!a.ok || !b.ok) throw new Error();
    const res = await mergeCustomers(actor, { sourceId: b.data.id, targetId: a.data.id });
    expect(res.ok).toBe(true);
    const p = await getCustomerProfile(actor, a.data.id);
    if (p.mergedIntoId !== null) throw new Error();
    expect(p.addresses.map((x) => x.line1).sort()).toEqual(["1 First St", "2 Second St"]);
    expect(p.addresses.filter((x) => x.isPrimary)).toHaveLength(1);
    expect(p.customer.tags.sort()).toEqual(["a", "b"]);
    expect(p.customer.phone).toBe("9025550199");
    const gone = await getCustomerProfile(actor, b.data.id);
    expect(gone.mergedIntoId).toBe(a.data.id);
    expect((await listCustomers(actor)).total).toBe(1);
  });

  it("merge handles every table that references customers", async () => {
    const rows = await systemDb().execute<{ table_name: string; column_name: string }>(sql`
      select kcu.table_name, kcu.column_name
      from information_schema.table_constraints tc
      join information_schema.key_column_usage kcu on kcu.constraint_name = tc.constraint_name
      join information_schema.constraint_column_usage ccu on ccu.constraint_name = tc.constraint_name
      where tc.constraint_type = 'FOREIGN KEY' and ccu.table_name = 'customers' and ccu.column_name = 'id' and kcu.table_name <> 'customers'`);
    const fks = rows.map((r) => `${r.table_name}.${r.column_name}`).sort();
    const handled = CUSTOMER_REFERENCES.map((r) => `${r.table}.${r.column}`).sort();
    expect(handled).toEqual(fks);
  });

  it("archives and filters", async () => {
    const { actor } = await createOrgWithOwner();
    const a = await createCustomer(actor, { firstName: "Old" });
    if (!a.ok) throw new Error();
    await setCustomerArchived(actor, { id: a.data.id, archived: true });
    expect((await listCustomers(actor)).total).toBe(0);
    expect((await listCustomers(actor, { status: "archived" })).total).toBe(1);
  });

  it("deletes a customer so they leave every list and search", async () => {
    const { actor } = await createOrgWithOwner();
    const a = await createCustomer(actor, { firstName: "Gone", lastName: "Soon", phone: "9025550177" });
    if (!a.ok) throw new Error();
    expect((await listCustomers(actor, { q: "5550177" })).total).toBe(1);
    expect((await deleteCustomer(actor, { id: a.data.id })).ok).toBe(true);
    expect((await listCustomers(actor, { q: "5550177" })).total).toBe(0);
    expect((await listCustomers(actor, { status: "archived" })).total).toBe(0);
    const again = await deleteCustomer(actor, { id: a.data.id });
    expect(again.ok).toBe(false);
    const tech = await addMember(actor, "technician", "Tech Del");
    const b = await createCustomer(actor, { firstName: "Keep" });
    if (!b.ok) throw new Error();
    expect((await deleteCustomer(tech.actor, { id: b.data.id })).ok).toBe(false);
  });

  it("technicians can view but not create customers", async () => {
    const { actor } = await createOrgWithOwner();
    const tech = await addMember(actor, "technician", "Tech One");
    const res = await createCustomer(tech.actor, { firstName: "Nope" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.code).toBe("FORBIDDEN");
    const a = await createCustomer(actor, { firstName: "Real" });
    if (!a.ok) throw new Error();
    const addr = await addAddress(tech.actor, { customerId: a.data.id, line1: "9 Nope Rd" });
    expect(addr.ok).toBe(false);
  });
});

describe("leads", () => {
  it("creates in the first stage, moves through the pipeline and converts to a customer", async () => {
    const { actor } = await createOrgWithOwner();
    const stages = await listStages(actor);
    const lead = await createLead(actor, { firstName: "Bob", lastName: "Lee", phone: "902 555 0177", addressLine1: "7 Water St", city: "Summerside", estimatedValue: "450" });
    expect(lead.ok).toBe(true);
    if (!lead.ok) return;
    let rows = await listLeads(actor);
    expect(rows[0].stageName).toBe("New");
    expect(rows[0].estimatedValueCents).toBe(45000);
    await moveLeadStage(actor, { id: lead.data.id, stageId: stages.find((s) => s.name === "Quoted")!.id });
    rows = await listLeads(actor);
    expect(rows[0].stageName).toBe("Quoted");
    const conv = await convertLead(actor, { id: lead.data.id });
    expect(conv.ok).toBe(true);
    if (!conv.ok) return;
    rows = await listLeads(actor);
    expect(rows[0].stageKind).toBe("won");
    expect(rows[0].customerId).toBe(conv.data.customerId);
    const p = await getCustomerProfile(actor, conv.data.customerId);
    if (p.mergedIntoId !== null) throw new Error();
    expect(p.addresses[0].line1).toBe("7 Water St");
    // converting twice is harmless
    const again = await convertLead(actor, { id: lead.data.id });
    expect(again.ok && again.data.customerId).toBe(conv.data.customerId);
  });

  it("flags a lead that matches an existing customer", async () => {
    const { actor } = await createOrgWithOwner();
    await createCustomer(actor, { firstName: "Existing", email: "e@example.com" });
    const res = await createLead(actor, { firstName: "E", email: "E@example.com" });
    expect(res.ok).toBe(false);
    if (!res.ok) expect(res.error.message).toMatch(/customer Existing/);
  });

  it("imports CSV: maps headers, skips duplicates, reports bad rows", async () => {
    const { actor } = await createOrgWithOwner();
    await createCustomer(actor, { firstName: "Already", phone: "9025550001" });
    const csv = [
      "Name,Phone,Email,Address,City,Source,Notes",
      'Sam Doe,902-555-0002,sam@example.com,"1 Main St, Unit 2",Charlottetown,Google,"Wants ""windows"""',
      "Already Here,902-555-0001,,,,,",
      ",,,,,,",
      "Dup In File,902-555-0002,,,,,",
      "Bad Email,,not-an-email,,,,",
      "Pat Kim,,pat@example.com,,,,",
    ].join("\n");
    const res = await importLeadsCsv(actor, { csv });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.created).toBe(2);
    expect(res.data.skippedDuplicates).toBe(2);
    expect(res.data.errors).toHaveLength(1);
    expect(res.data.errors[0].row).toBe(6);
    const rows = await listLeads(actor);
    const sam = rows.find((r) => r.displayName === "Sam Doe")!;
    expect(sam.sourceName).toBe("Google");
    expect(sam.addressLine1).toBe("1 Main St, Unit 2");
    expect(rows.find((r) => r.displayName === "Pat Kim")!.sourceName).toBe("Import");
  });

  it("funnel counts progression and conversions by source", async () => {
    const { actor } = await createOrgWithOwner();
    const stages = await listStages(actor);
    const a = await createLead(actor, { firstName: "A", phone: "9025551001" });
    await createLead(actor, { firstName: "B", phone: "9025551002" });
    if (!a.ok) throw new Error();
    await moveLeadStage(actor, { id: a.data.id, stageId: stages.find((s) => s.name === "Quoted")!.id });
    const f = await leadFunnel(actor);
    expect(f.total).toBe(2);
    expect(f.funnel[0].reached).toBe(2);
    expect(f.funnel.find((x) => x.name === "Quoted")!.reached).toBe(1);
  });
});
