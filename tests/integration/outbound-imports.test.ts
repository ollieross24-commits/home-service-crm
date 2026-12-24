import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { domainEvents, files, outboundFields, outboundImports, outboundLists, outboundMessages, outboundPeople, outboundProspects } from "@/server/db/schema";
import { addNote, addProspect, addProspectTask, PROSPECT_FILE, importRows, listImports, logCall, saveField, savePerson, startImport, undoImport, updateProspect } from "@/server/domain/outbound";
import { globalSearch } from "@/server/domain/search";
import { createAgency } from "../support/agency";
import { createOrgWithOwner } from "../support/factories";
import { bringIn } from "../support/import";

const all = (org: string) => systemDb().select().from(outboundProspects).where(eq(outboundProspects.organizationId, org)).orderBy(outboundProspects.company);
const people = (org: string) => systemDb().select().from(outboundPeople).where(eq(outboundPeople.organizationId, org)).orderBy(outboundPeople.name);
const one = async (org: string, company: string) => (await all(org)).find((p) => p.company === company)!;

describe("importing prospects", () => {
  it("brings in fields, own fields, tags and a list, and tells nobody", async () => {
    const a = await createAgency();
    const org = a.organizationId;
    await saveField.orThrow(a.actor, { label: "Trucks", type: "number" });
    const { id, counts } = await bringIn(a.actor, "Business Name,First Name,Last Name,Phone,Email,Province,Tags,DNC,Trucks,Owner's dog\nHarbour Roofing,Hana,Lee,902-555-0181,Hana@X.test,PE,\"hot, roof\",,4,Rex\n,Sam,Cole,902-555-0182,,ON,,yes,lots,\n,,,902-555-0183,,,,,,\nBad Phone Inc,,,12,nope,,,,,", {
      columns: ["company", "firstName", "lastName", "phone", "email", "region", "tags", "dnc", "field:trucks", "new:Owner's dog"],
      newList: "December",
      tags: [" from  ghl ", "hot"],
    });
    expect(counts).toEqual({ rows: 4, added: 3, people: 0, filled: 0, already: 0, unnamed: 1, stops: 0, phone: 1, email: 1, field: 1 });
    const [list] = await systemDb().select().from(outboundLists).where(eq(outboundLists.organizationId, org));
    const dog = (await systemDb().select().from(outboundFields).where(eq(outboundFields.organizationId, org))).find((f) => f.label === "Owner's dog")!;
    expect(await one(org, "Harbour Roofing")).toMatchObject({ contactName: "Hana Lee", phone: "9025550181", email: "hana@x.test", timezone: "America/Halifax", tags: ["from ghl", "hot", "roof"], custom: { trucks: 4, [dog.key]: "Rex" }, listId: list.id, importId: id, consentBasis: null, ownerId: a.owner.id, dnc: false });
    expect(list.name).toBe("December");
    // A person without a business goes by their own name, and never gets called.
    expect(await one(org, "Sam Cole")).toMatchObject({ contactName: "Sam Cole", dnc: true, stage: "lost", lostReason: "Do not call", nextCallAt: null });
    expect(await systemDb().select().from(outboundMessages).where(eq(outboundMessages.organizationId, org))).toHaveLength(0);
    expect((await systemDb().select().from(domainEvents).where(eq(domainEvents.organizationId, org))).filter((e) => e.type.startsWith("outbound."))).toHaveLength(0);
    expect((await listImports(a.actor))[0]).toMatchObject({ id, name: "list.csv", list: "December", counts });
  });

  it("leaves people on file alone, but a stop always counts", async () => {
    const a = await createAgency();
    const org = a.organizationId;
    const { id } = await addProspect.orThrow(a.actor, { company: "Harbour Roofing", contactName: "Hana Lee", phone: "902-555-0181", email: "hana@x.test" } as never);
    await savePerson.orThrow(a.actor, { prospectId: id, name: "Moe", phone: "902-555-0182", email: "moe@x.test" });
    const { counts } = await bringIn(a.actor, "Company,Contact,Phone,Email,City,Do not call,Unsubscribed\nHarbour,Hana Lee,,HANA@x.test,Summerside,,yes\nWhoever,Moe,902 555 0182,,Souris,yes,\nHarbour,Hana Lee,902-555-0181,,Souris,,");
    expect(counts).toMatchObject({ added: 0, already: 3, filled: 0, stops: 2 });
    expect(await one(org, "Harbour Roofing")).toMatchObject({ city: null, dndEmail: true, dnc: false, stage: "new" });
    expect(await people(org)).toMatchObject([{ name: "Moe", dnc: true, dndEmail: false }]);
    // A client who doesn't want calls is still a client.
    await systemDb().update(outboundProspects).set({ stage: "won", nextCallAt: new Date() }).where(eq(outboundProspects.id, id));
    await bringIn(a.actor, "Company,Phone,DNC\nHarbour,902-555-0181,1");
    expect(await one(org, "Harbour Roofing")).toMatchObject({ dnc: true, stage: "won", lostReason: null, nextCallAt: null });
  });

  it("fills in blanks and changes nothing else, when asked to", async () => {
    const a = await createAgency();
    const org = a.organizationId;
    const { id } = await addProspect.orThrow(a.actor, { company: "Harbour Roofing", contactName: "Hana Lee", phone: "902-555-0181", city: "Summerside" } as never);
    const taken = await addProspect.orThrow(a.actor, { company: "Other", phone: "902-555-0199", email: "taken@x.test" } as never);
    const { counts } = await bringIn(a.actor, "Company,Contact,Phone,Email,City,State,Website,Tags\nNew Name,Hana Lee,902-555-0181,hana@x.test,Souris,PE,harbour.test,new\nHarbour,Somebody Else,902-555-0181,else@x.test,,,,\nHarbour,Hana Lee,902-555-0181,taken@x.test,,,,", { fill: true });
    expect(counts).toMatchObject({ added: 0, filled: 1, already: 2 });
    expect(await one(org, "Harbour Roofing")).toMatchObject({ id, contactName: "Hana Lee", email: "hana@x.test", city: "Summerside", region: "PE", website: "harbour.test", timezone: "America/Halifax", tags: ["new"], consentBasis: null });
    expect(await one(org, "Other")).toMatchObject({ id: taken.id, contactName: null });
    // Somebody else on the same line is not her: their address doesn't go on her record.
    const b = await addProspect.orThrow(a.actor, { company: "Line", contactName: "Ann", phone: "902-555-0170" } as never);
    await bringIn(a.actor, "Company,Contact,Phone,Email\nLine,Bob,902-555-0170,bob@x.test", { fill: true });
    expect(await one(org, "Line")).toMatchObject({ id: b.id, contactName: "Ann", email: null });
  });

  it("keeps people at one business together, also across batches and on one number", async () => {
    const a = await createAgency();
    const org = a.organizationId;
    const filler = Array.from({ length: 498 }, (_, i) => `Filler ${i},,,,`).join("\n");
    const { counts } = await bringIn(a.actor, `Company,Contact,Phone,Email,City\nHarbour Roofing,Hana Lee,902-555-0181,,Summerside\nharbour roofing,Moe,902-555-0181,moe@x.test,\n${filler}\nHarbour Roofing,Bea,902-555-0183,,Summerside\nHarbour Roofing,Far Away,416-555-0100,,Toronto\nHarbour Roofing,Moe,902-555-0181,,\nHarbour Roofing,,,,`, { together: true });
    expect(counts).toMatchObject({ rows: 504, added: 500, people: 2, already: 2 });
    const mine = (await all(org)).filter((p) => p.company === "Harbour Roofing");
    expect(mine.map((p) => p.contactName).sort()).toEqual(["Far Away", "Hana Lee"]);
    expect((await people(org)).map((e) => [e.name, e.prospectId])).toEqual([["Bea", mine.find((p) => p.contactName === "Hana Lee")!.id], ["Moe", mine.find((p) => p.contactName === "Hana Lee")!.id]]);
    // Asked not to: a row each.
    const b = await createAgency();
    expect((await bringIn(b.actor, "Company,Contact,Phone\nX,A,902-555-0101\nX,B,902-555-0102")).counts).toMatchObject({ added: 2, people: 0 });
  });

  it("counts a batch once, however often it's sent", async () => {
    const a = await createAgency();
    const { id } = await startImport.orThrow(a.actor, { name: "x", columns: ["company"] });
    const send = (from: number, rows: string[][]) => importRows.orThrow(a.actor, { id, from, rows });
    await Promise.all([send(0, [["A"], ["B"]]), send(0, [["A"], ["B"]])]);
    expect(await send(2, [["C"]])).toMatchObject({ rows: 3, added: 3 });
    await expect(send(9, [["D"]])).rejects.toThrow(/missing in between/);
    expect(await all(a.organizationId)).toHaveLength(3);
  });

  it("undoes an import, and keeps everybody something happened with", async () => {
    const a = await createAgency();
    const org = a.organizationId;
    const { id } = await bringIn(a.actor, `Company,Contact,Phone\n${["Called", "Noted", "Edited", "Todo", "Peopled", "Filed", "Idle", "Idle 2"].map((c, i) => `${c},P${i},902-555-01${i}0`).join("\n")}\nIdle,Second,902-555-0199`, { together: true });
    const before = await addProspect.orThrow(a.actor, { company: "Before" } as never);
    const p = async (c: string) => (await one(org, c)).id;
    await logCall.orThrow(a.actor, { prospectId: await p("Called"), outcome: "no_answer" } as never);
    await addNote.orThrow(a.actor, { prospectId: await p("Noted"), body: "Nice" });
    await updateProspect.orThrow(a.actor, { id: await p("Edited"), company: "Edited", city: "Souris" } as never);
    await addProspectTask.orThrow(a.actor, { prospectId: await p("Todo"), title: "Send it", assigneeId: null });
    await savePerson.orThrow(a.actor, { prospectId: await p("Peopled"), name: "Added by hand" });
    await systemDb().insert(files).values({ organizationId: org, storageKey: `t/${Math.random()}`, filename: "Quote.pdf", contentType: "application/pdf", sizeBytes: 10, entityType: PROSPECT_FILE, entityId: await p("Filed") });
    // Editing doesn't wipe where they came from.
    expect((await one(org, "Edited")).source).toBe("CSV import");
    expect(await undoImport.orThrow(a.actor, { id })).toEqual({ removed: 2, next: null });
    expect((await all(org)).map((x) => x.company)).toEqual(["Before", "Called", "Edited", "Filed", "Noted", "Peopled", "Todo"]);
    expect((await one(org, "Before")).id).toBe(before.id);
    await expect(undoImport.orThrow(a.actor, { id })).rejects.toThrow(/already undone/);
    await expect(importRows.orThrow(a.actor, { id, from: 9, rows: [["Late", "", ""]] })).rejects.toThrow(/was undone/);
    expect((await listImports(a.actor))[0]).toMatchObject({ counts: { added: 8, people: 1, removed: 2 } });
  });

  it("undoes a long list in parts, and gets to everybody", async () => {
    const a = await createAgency();
    const { id } = await bringIn(a.actor, `Company\n${Array.from({ length: 2100 }, (_, i) => `Biz ${i}`).join("\n")}`);
    await addNote.orThrow(a.actor, { prospectId: (await one(a.organizationId, "Biz 7")).id, body: "Nice" });
    const first = await undoImport.orThrow(a.actor, { id });
    expect(first.next).toBeTruthy();
    expect((await listImports(a.actor))[0].undoneAt).toBeNull();
    expect(await undoImport.orThrow(a.actor, { id, after: first.next })).toEqual({ removed: 2099, next: null });
    expect((await all(a.organizationId)).map((p) => p.company)).toEqual(["Biz 7"]);
  });

  it("belongs to one business, and to people who may", async () => {
    const [a, b] = [await createAgency(), await createAgency(`Other ${Math.random()}`)];
    const { id } = await startImport.orThrow(a.actor, { name: "x", columns: ["company"] });
    const [list] = await systemDb().insert(outboundLists).values({ organizationId: b.organizationId, name: "Theirs" }).returning();
    await expect(importRows.orThrow(b.actor, { id, from: 0, rows: [["A"]] })).rejects.toThrow(/not found/i);
    await expect(undoImport.orThrow(b.actor, { id })).rejects.toThrow(/not found/i);
    await expect(startImport.orThrow(a.actor, { name: "x", columns: ["company"], listId: list.id })).rejects.toThrow(/not found/i);
    const may = (...permissions: string[]) => ({ ...a.actor, permissions }) as never;
    await expect(startImport.orThrow(may("leads.view"), { name: "x", columns: ["company"] })).rejects.toThrow();
    await expect(startImport.orThrow(may("leads.view", "leads.create"), { name: "x", columns: ["company"], fill: true })).rejects.toThrow();
    await expect(startImport.orThrow(may("leads.view", "leads.create"), { name: "x", columns: ["company", "new:Dog"] })).rejects.toThrow();
    await expect(undoImport.orThrow(may("leads.view", "leads.create", "leads.edit"), { id })).rejects.toThrow();
    const filling = await startImport.orThrow(a.actor, { name: "x", columns: ["company"], fill: true });
    await expect(importRows.orThrow(may("leads.view", "leads.create"), { id: filling.id, from: 0, rows: [["A"]] })).rejects.toThrow();
    expect((await importRows.orThrow(may("leads.view", "leads.create"), { id, from: 0, rows: [["A"]] })).added).toBe(1);
    for (const columns of [["phone"], ["company", "company"], ["company", "ownerId"], ["company", "field:nope"], ["company", "field:__proto__"], []]) await expect(startImport.orThrow(a.actor, { name: "x", columns })).rejects.toThrow();
    const o = await createOrgWithOwner();
    await expect(startImport.orThrow(o.actor, { name: "x", columns: ["company"] })).rejects.toThrow(/not found/i);
    expect(await systemDb().select().from(outboundImports).where(and(eq(outboundImports.organizationId, o.organizationId)))).toHaveLength(0);
  });
});

describe("the top search", () => {
  it("finds prospects and the people there, for the agency only", async () => {
    const [a, b] = [await createAgency(), await createAgency(`Other ${Math.random()}`)];
    await bringIn(a.actor, "Company,Contact,Phone\nQuayside 100% Roofing,Hana Zimmer,902-555-0181\nQuayside 100% Roofing,Moe Quill,902-555-0182", { together: true });
    const find = async (actor: typeof a.actor, q: string) => (await globalSearch(actor, q)).filter((r) => r.type === "Prospects").map((r) => [r.title, r.subtitle]);
    expect(await find(a.actor, "quayside")).toEqual([["Quayside 100% Roofing", "Hana Zimmer"]]);
    expect(await find(a.actor, "Quill")).toEqual([["Quayside 100% Roofing", "Moe Quill"]]);
    expect(await find(a.actor, "5550182")).toHaveLength(1);
    expect(await find(a.actor, "100%")).toHaveLength(1);
    expect(await find(a.actor, "1_0")).toHaveLength(0);
    expect(await find(b.actor, "quayside")).toHaveLength(0);
    expect(await find({ ...a.actor, permissions: ["jobs.view"] } as never, "quayside")).toHaveLength(0);
  });
});
