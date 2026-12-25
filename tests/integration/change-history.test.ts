import { describe, expect, it } from "vitest";
import { and, eq, sql } from "drizzle-orm";
import { systemDb, withSystemTenant, withTenant } from "@/server/db/client";
import { auditLogs, customers, files, giftCertificates, integrations, leads, memberships, notes, organizations, outboundProspects, roles } from "@/server/db/schema";
import { changeHistory, type HistoryFilter } from "@/server/domain/history";
import { noteExport } from "@/server/domain/history/exports";
import { createCustomer, deleteCustomer, updateCustomer } from "@/server/domain/customers";
import { exportLeadsCsv } from "@/server/domain/leads";
import { exportPayouts } from "@/server/domain/affiliates";
import { createRole, updateRolePermissions } from "@/server/domain/team";
import { savePlan } from "@/server/domain/clients";
import * as o from "@/server/domain/outbound";
import type { Actor } from "@/server/domain/_core/actor";
import { THINGS } from "@/lib/change-history";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner, expectDbError } from "../support/factories";

const logs = (org: string, table: string) => systemDb().select().from(auditLogs).where(and(eq(auditLogs.organizationId, org), eq(auditLogs.entityType, table))).orderBy(auditLogs.seq);
const customer = (actor: Actor, lastName: string) => createCustomer.orThrow(actor, { firstName: "Jane", lastName, type: "residential", email: "", phone: "" } as never);
const told = async (actor: Actor, f: HistoryFilter = {}) => (await changeHistory(actor, f)).entries.map((e) => `${e.who ?? "-"} ${e.verb} ${e.count === 1 ? "" : `${e.count} `}${e.what}${e.name ? ` ${e.name}` : ""}`);
/** Leaves out what setting the business up wrote down. */
const fresh = (org: string) => systemDb().execute(sql`delete from audit_logs where organization_id = ${org}`);

describe("what's written down", () => {
  it("every table that's followed has words for it, and the other way round", async () => {
    const followed = (await systemDb().execute<{ t: string }>(sql`select tgrelid::regclass::text as t from pg_trigger where tgname = 'audit_row'`)).map((r) => r.t).sort();
    expect(Object.keys(THINGS).sort()).toEqual(followed);
    const cols = new Set((await systemDb().execute<{ c: string }>(sql`select table_name || '.' || column_name as c from information_schema.columns where table_schema = 'public'`)).map((r) => r.c));
    const wrong = Object.entries(THINGS).flatMap(([t, d]) => [...(d.by ?? []), ...Object.keys(d.fields ?? {})].map((c) => `${t}.${c}`)).filter((c) => !cols.has(c));
    expect(wrong).toEqual([]);
  });

  it("keeps what changed and which one it was, and skips counters", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    const c = await customer(a.actor, "Smith");
    await fresh(a.organizationId);
    await systemDb().update(customers).set({ email: "jane@x.test" }).where(eq(customers.id, c.id));
    await systemDb().update(customers).set({ referralCode: "abc123" }).where(eq(customers.id, c.id));
    const got = await logs(a.organizationId, "customers");
    expect(got).toHaveLength(1);
    expect(got[0]).toMatchObject({ action: "update", actorUserId: null, before: { display_name: "Jane Smith" }, after: { email: "jane@x.test", display_name: "Jane Smith" } });
    expect(got[0].after).not.toHaveProperty("tags");
  });

  it("never holds a key, a code or a picture, only that it changed", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    const org = a.organizationId;
    const db = systemDb();
    await db.insert(integrations).values({ organizationId: org, provider: "quo", credentialsEncrypted: "SECRET-1", config: { webhook: "https://x.test/SECRET-2" } } as never);
    await db.update(integrations).set({ credentialsEncrypted: "SECRET-3" }).where(eq(integrations.organizationId, org));
    await db.update(memberships).set({ calendarToken: "SECRET-4", photoData: "SECRET-5" }).where(eq(memberships.organizationId, org));
    await db.update(organizations).set({ settings: sql`${organizations.settings} || '{"vendingFeedToken": "SECRET-6", "chargeTax": false}'::jsonb` }).where(eq(organizations.id, org));
    await db.update(organizations).set({ adminNote: "SECRET-7" }).where(eq(organizations.id, org));
    await db.insert(giftCertificates).values({ organizationId: org, code: "SECRET-8", valueCents: 5000, token: "SECRET-9", toName: "Bo", issuedOn: "2026-12-25" } as never);
    await db.update(giftCertificates).set({ toName: "Bob" }).where(eq(giftCertificates.organizationId, org));
    const all = JSON.stringify(await db.select().from(auditLogs).where(eq(auditLogs.organizationId, org)));
    expect(all.match(/SECRET-\d/g)).toBeNull();
    const kept = (await logs(org, "integrations")).map((l) => [l.action, l.after]);
    expect(kept).toEqual([["insert", expect.not.objectContaining({ credentials_encrypted: expect.anything() })], ["update", { provider: "quo", credentials_encrypted: { hidden: true } }]].map((x) => [x[0], expect.objectContaining(x[0] === "insert" ? { provider: "quo" } : { credentials_encrypted: { hidden: true } })]));
    const lines = (await changeHistory(a.actor, { who: "all" })).entries.flatMap((e) => e.lines.map((l) => l.label));
    expect(lines).toEqual(expect.arrayContaining(["Connection", "Private calendar address", "Photo"]));
  });

  it("keeps the parts of the settings that moved, not the whole page", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    await fresh(a.organizationId);
    await systemDb().update(organizations).set({ settings: sql`${organizations.settings} || '{"invoiceDueDays": 21}'::jsonb` }).where(eq(organizations.id, a.organizationId));
    const [l] = await logs(a.organizationId, "organizations");
    expect((l.after as { settings: unknown }).settings).toEqual({ invoiceDueDays: 21 });
    expect(JSON.stringify(l.before).length).toBeLessThan(400);
  });

  it("nobody can change or clear it, or write in another business's", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    const b = await createOrgWithOwner("Bravo Wash");
    const scope = { organizationId: a.organizationId, userId: a.owner.id };
    await expectDbError(withTenant(scope, (tx) => tx.update(auditLogs).set({ action: "x" })), /permission denied/);
    await expectDbError(withTenant(scope, (tx) => tx.insert(auditLogs).values({ organizationId: b.organizationId, action: "export", entityType: "leads" })), /row-level security/);
  });
});

describe("reading it", () => {
  it("says who did what, with the old and the new value", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    const c = await customer(a.actor, "Smith");
    await fresh(a.organizationId);
    await updateCustomer.orThrow(a.actor, { id: c.id, firstName: "Jane", lastName: "Doe", type: "residential", email: "jane@doe.test", phone: "" } as never);
    const [e] = (await changeHistory(a.actor)).entries;
    expect(e).toMatchObject({ who: a.owner.name, verb: "changed", what: "customer", name: "Jane Doe", href: `/customers/${c.id}`, record: `customers:${c.id}` });
    expect(e.lines).toEqual(expect.arrayContaining([{ label: "Name", from: "Jane Smith", to: "Jane Doe" }, { label: "Email", from: null, to: "jane@doe.test" }]));
    await deleteCustomer.orThrow(a.actor, { id: c.id });
    const [gone] = (await changeHistory(a.actor, { action: "deleted" })).entries;
    expect(gone).toMatchObject({ verb: "deleted", name: "Jane Doe", href: null });
    expect((await changeHistory(a.actor, { action: "changed" })).entries.map((x) => x.verb)).toEqual(["changed"]);
  });

  it("reads an import as one entry", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    await fresh(a.organizationId);
    await withSystemTenant({ organizationId: a.organizationId, userId: a.owner.id }, (tx) => tx.insert(customers).values(Array.from({ length: 30 }, (_, i) => ({ organizationId: a.organizationId, displayName: `Person ${i}`, type: "residential" as const }))));
    const { entries, next } = await changeHistory(a.actor);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({ count: 30, what: "customers", some: ["Person 0", "Person 1", "Person 2"] });
    expect(next).toBeNull();
  });

  it("filters by person, kind and day, and pages without losing or repeating anything", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    const cleo = (await addMember(a.actor, "admin", "Cleo Park")).actor;
    await fresh(a.organizationId);
    for (let i = 0; i < 45; i++) await systemDb().execute(sql`insert into audit_logs (organization_id, actor_user_id, action, entity_type, entity_id, after, created_at) values (${a.organizationId}, ${cleo.userId}, 'insert', 'customers', gen_random_uuid(), ${JSON.stringify({ display_name: `C${i}` })}::jsonb, timestamptz '2026-03-10 12:00:00.123456+00' + ${i} * interval '1 microsecond')`);
    const first = await changeHistory(a.actor);
    const second = await changeHistory(a.actor, { before: first.next! });
    expect([...first.entries, ...second.entries].map((e) => e.name)).toEqual(Array.from({ length: 45 }, (_, i) => `C${44 - i}`));
    expect(second.next).toBeNull();
    expect(await told(a.actor, { who: a.owner.id })).toEqual([]);
    expect(await told(a.actor, { who: "auto" })).toEqual([]);
    expect(await told(a.actor, { kind: "money" })).toEqual([]);
    expect((await told(a.actor, { who: cleo.userId!, kind: "customers", from: "2026-03-10", to: "2026-03-10" })).length).toBe(40);
    expect(await told(a.actor, { from: "2026-03-11" })).toEqual([]);
    expect(await told(a.actor, { to: "2026-03-09" })).toEqual([]);
    // Whatever somebody types in the address, it's an empty or a normal page.
    for (const f of [{ before: "2026-99-99 00:00:00" }, { before: "'; drop table x" }, { who: "x" }, { kind: "constructor" }, { action: "toString" }, { from: "2026-02-31" }] as HistoryFilter[]) expect((await changeHistory(a.actor, f)).entries.length).toBeGreaterThanOrEqual(0);
    for (const record of ["customers", "customers:1", "constructor:00000000-0000-0000-0000-000000000000", "user:00000000-0000-0000-0000-000000000000"]) expect(await told(a.actor, { record })).toEqual([]);
  });

  it("writes down downloads", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    await fresh(a.organizationId);
    await exportLeadsCsv(a.actor);
    await noteExport(a.actor, "report", 12, "Monthly revenue, Dec 1 to Dec 31");
    expect(await told(a.actor, { action: "exported" })).toEqual([`${a.owner.name} downloaded the report Monthly revenue, Dec 1 to Dec 31`, `${a.owner.name} downloaded 0 leads`]);
  });

  it("shows what a role gained, and who is on the team by name", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    const role = await createRole.orThrow(a.actor, { name: "Bookkeeper", permissions: ["invoices.view"] });
    await updateRolePermissions.orThrow(a.actor, { roleId: role.id, name: "Bookkeeper", permissions: ["invoices.view", "payments.view"] });
    const [e] = (await changeHistory(a.actor, { kind: "team" })).entries;
    expect(e).toMatchObject({ what: "role", name: "Bookkeeper", lines: [{ label: "Permissions", note: "added View payments" }] });
  });
});

describe("who gets to read what", () => {
  it("needs the permission, and only covers what somebody may see anyway", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    const cleo = (await addMember(a.actor, "admin", "Cleo Park")).actor;
    await fresh(a.organizationId);
    await customer(a.actor, "Smith");
    await withSystemTenant({ organizationId: a.organizationId, userId: a.owner.id }, (tx) => tx.execute(sql`insert into pay_rates (organization_id, user_id, kind, amount, effective_from) values (${a.organizationId}, ${cleo.userId}, 'hourly', 2500, '2026-01-01')`));
    await noteExport(a.actor, "t4", 3, "2026");
    expect((await told(cleo)).join("|")).toMatch(/T4 totals.*pay rate Cleo Park.*customer Jane Smith/);
    const some = { ...cleo, permissions: ["audit.view", "customers.view"] };
    expect(await told(some)).toEqual([`${a.owner.name} added customer Jane Smith`]);
    expect((await changeHistory(some)).kinds).toEqual(["customers"]);
    const [rate] = await logs(a.organizationId, "pay_rates");
    expect(await told(some, { record: `pay_rates:${rate.entityId}` })).toEqual([]);
    await expect(changeHistory({ ...cleo, permissions: ["customers.view"] })).rejects.toThrow();
    // Another business's entries stay there, also when its record's id is known.
    const b = await createOrgWithOwner("Bravo Wash");
    const [c] = await logs(a.organizationId, "customers");
    expect(await told(b.actor, { record: `customers:${c.entityId}` })).toEqual([]);
  });

  it("somebody with their own prospects only doesn't read about everybody's here", async () => {
    const a = await createAgency("History Agency");
    const rep = (await addMember(a.actor, "sales", "Ann")).actor;
    await fresh(a.organizationId);
    const p = await o.addProspect.orThrow(a.actor, { company: "Harbour Roofing", phone: "9025550188" } as never);
    await systemDb().insert(leads).values({ organizationId: a.organizationId, displayName: "A plain lead", stageId: sql`(select id from lead_stages where organization_id = ${a.organizationId} limit 1)` } as never);
    await systemDb().insert(notes).values({ organizationId: a.organizationId, entityType: "lead", entityId: p.id, body: "x" } as never);
    await systemDb().delete(notes).where(eq(notes.organizationId, a.organizationId));
    const all = { ...rep, permissions: [...rep.permissions, "audit.view", "leads.export"] };
    await o.exportProspects(a.actor, {} as never);
    expect((await told(all, { who: "all" })).join("|")).toMatch(/prospect Harbour Roofing/);
    const limited = { ...all, ownProspectsOnly: true };
    const seen = (await told(limited, { who: "all" })).join("|");
    expect(seen).toMatch(/lead A plain lead/);
    expect(seen).not.toMatch(/Harbour|prospect|note/);
    expect(await told(limited, { record: `outbound_prospects:${p.id}` })).toEqual([]);
    expect((await changeHistory(limited)).kinds).not.toContain("outbound");
  });

  it("a file or a note goes by what it's attached to, and a deleted note takes its words with it", async () => {
    const a = await createOrgWithOwner("Alpha Wash");
    const org = a.organizationId;
    await fresh(org);
    const put = async (entityType: string | null) => {
      const [f] = await systemDb().insert(files).values({ organizationId: org, storageKey: crypto.randomUUID(), filename: `${entityType}.pdf`, contentType: "application/pdf", sizeBytes: 1, entityType, entityId: a.organizationId } as never).returning({ id: files.id });
      await systemDb().delete(files).where(eq(files.id, f.id));
      return f.id;
    };
    const secret = await put("staff_agreement");
    for (const t of ["customer", "expense", "prospect", null]) await put(t);
    const [n] = await systemDb().insert(notes).values({ organizationId: org, entityType: "customer", entityId: org, body: "GATE 4821" } as never).returning({ id: notes.id });
    await systemDb().update(notes).set({ body: "GATE 9999" }).where(eq(notes.id, n.id));
    await systemDb().delete(notes).where(eq(notes.id, n.id));
    expect(JSON.stringify(await logs(org, "notes"))).not.toMatch(/GATE/);
    const some = { ...a.actor, permissions: ["audit.view", "customers.view"] };
    expect(await told(some, { who: "all" })).toEqual(["- deleted note", "- changed note", "- deleted file customer.pdf"]);
    expect(await told(some, { record: `files:${secret}` })).toEqual([]);
    // The business isn't an agency, so its owner doesn't read about prospects' files either.
    expect((await told(a.actor, { who: "all", action: "deleted" })).filter((t) => t.includes("file"))).toEqual(["- deleted file expense.pdf", "- deleted file customer.pdf", "- deleted file staff_agreement.pdf"]);
  });

  it("client accounts and affiliates are only for whoever runs Squall, like their pages", async () => {
    const a = await createAgency("Locked Agency");
    const admin = (await addMember(a.actor, "admin", "Adam Admin")).actor;
    await fresh(a.organizationId);
    await savePlan(a.actor, { name: "Growth", price: "199", setup: "0", trialDays: "14", maxPeople: "" });
    await exportPayouts(a.actor);
    await o.addProspect.orThrow(a.actor, { company: "Harbour Roofing", phone: "9025550177" } as never);
    const [plan] = await logs(a.organizationId, "client_plans");
    expect(await told(admin)).toEqual([`${a.owner.name} added prospect Harbour Roofing`]);
    expect(await told(admin, { record: `client_plans:${plan.entityId}` })).toEqual([]);
    expect(await told(a.actor)).toHaveLength(3);
    // The lock on outbound closes its history too.
    await systemDb().update(organizations).set({ billingStatus: "trialing" }).where(eq(organizations.id, a.organizationId));
    expect((await told(a.actor)).join()).not.toMatch(/prospect|plan|payout/);
  });

  it("changes made on the agency's own screens carry the person's name", async () => {
    const a = await createAgency("Named Agency");
    await fresh(a.organizationId);
    await systemDb().insert(outboundProspects).values({ organizationId: a.organizationId, company: "By itself" });
    await savePlan(a.actor, { name: "Growth", price: "199", setup: "0", trialDays: "14", maxPeople: "" });
    await exportPayouts(a.actor);
    expect(await told(a.actor, { who: "auto" })).toEqual(["- added prospect By itself"]);
    expect((await told(a.actor)).some((t) => t.startsWith(`${a.owner.name} added client plan Growth`))).toBe(true);
    expect(await systemDb().select().from(roles).where(eq(roles.organizationId, a.organizationId))).not.toHaveLength(0);
  });
});
