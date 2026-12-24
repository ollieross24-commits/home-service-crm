import { describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { outboundDeals, outboundProspects, tasks } from "@/server/db/schema";
import { addNote, addProspect, addProspectTask, archivePipeline, bulkUpdate, createDeal, exportProspects, findDuplicates, listPipelines, listProspects, listTags, listViews, logCall, mergeProspects, moveDeal, pipelineBoard, prospectDetail, saveCustom, saveField, savePipeline, saveView, setConsent, setProspectStage, setTags } from "@/server/domain/outbound";
import { maySendAutomatically, rulesFromParam } from "@/lib/outbound-filters";
import { createAgency } from "../support/agency";
import { addMember, createOrgWithOwner } from "../support/factories";

type A = Awaited<ReturnType<typeof createAgency>>;
const add = async (a: A, v: Record<string, unknown>) => (await addProspect.orThrow(a.actor, { company: "Island HVAC", ...v } as never)).id;
const row = async (id: string) => (await systemDb().select().from(outboundProspects).where(eq(outboundProspects.id, id)))[0];
const deals = (id: string) => systemDb().select().from(outboundDeals).where(eq(outboundDeals.prospectId, id));

describe("outbound contacts", () => {
  it("filters by tags, own fields, dates and text, and a bad rule matches nobody", async () => {
    const a = await createAgency();
    const one = await add(a, { company: "Island HVAC", region: "PE", phone: "902-555-0101", niche: "HVAC" });
    const two = await add(a, { company: "100% Roofing", region: "ON", phone: "902-555-0102", niche: "Roofing" });
    await saveField.orThrow(a.actor, { label: "Trucks on the road", type: "number" });
    await saveField.orThrow(a.actor, { label: "Plan", type: "select", options: ["Basic", "Pro"] });
    await saveCustom.orThrow(a.actor, { id: one, values: { trucks_on_the_road: "12", plan: "Pro", made_up: "x" } });
    await setTags.orThrow(a.actor, { id: two, add: [" hot  lead ", "roof, er"] });
    const names = async (rules: { field: string; op: string; value?: string }[]) => (await listProspects(a.actor, { rules: rules.map((r) => ({ value: "", ...r })) })).rows.map((r) => r.company).sort();
    expect(await names([{ field: "custom.trucks_on_the_road", op: "gte", value: "10" }])).toEqual(["Island HVAC"]);
    expect(await names([{ field: "custom.plan", op: "is", value: "pro" }])).toEqual(["Island HVAC"]);
    expect(await names([{ field: "tags", op: "has", value: "hot lead" }])).toEqual(["100% Roofing"]);
    expect(await names([{ field: "tags", op: "lacks", value: "hot lead" }])).toEqual(["Island HVAC"]);
    expect(await names([{ field: "company", op: "contains", value: "%" }])).toEqual(["100% Roofing"]);
    expect(await names([{ field: "createdAt", op: "within", value: "1" }, { field: "region", op: "is", value: "pe" }])).toEqual(["Island HVAC"]);
    expect(await names([{ field: "lastCalledAt", op: "empty" }])).toHaveLength(2);
    expect(await names([{ field: "nonsense", op: "is", value: "x" }])).toEqual([]);
    expect(await names([{ field: "region", op: "is", value: "" }])).toEqual([]);
    expect(await names([{ field: "company", op: "is", value: "' or 1=1 --" }])).toEqual([]);
    expect((await row(one)).custom).toEqual({ trucks_on_the_road: 12, plan: "Pro" });
    expect((await saveCustom(a.actor, { id: one, values: { trucks_on_the_road: "lots" } })).ok).toBe(false);
    expect((await listTags(a.actor)).map((t) => t.tag).sort()).toEqual(["hot lead", "roof er"]);
    expect(rulesFromParam("{oops")).toEqual([]);

    await saveView.orThrow(a.actor, { name: "Ontario", rules: [{ field: "region", op: "is", value: "ON" }] });
    expect((await listViews(a.actor))[0]).toMatchObject({ name: "Ontario", count: 1 });
    const csv = await exportProspects(a.actor, { rules: [{ field: "region", op: "is", value: "PE" }] });
    expect(csv).toContain("Trucks on the road");
    expect(csv).toContain("Island HVAC");
    expect(csv).not.toContain("Roofing");
  });

  it("changes many at once, only inside this business", async () => {
    const a = await createAgency();
    const b = await createAgency("Other Agency");
    const mine = await add(a, { phone: "902-555-0111" });
    await add(a, { company: "B", phone: "902-555-0112", region: "ON" });
    const theirs = await add(b, { company: "Theirs", phone: "902-555-0113" });
    expect(await bulkUpdate.orThrow(a.actor, { target: { ids: [mine, theirs] }, change: { do: "tag", tag: "vip" } })).toEqual({ changed: 1, matched: 1 });
    expect((await row(theirs)).tags).toEqual([]);
    expect((await bulkUpdate.orThrow(a.actor, { target: { audience: { rules: [{ field: "region", op: "is", value: "ON" }] } }, change: { do: "dnc" } })).changed).toBe(1);
    expect((await bulkUpdate(a.actor, { target: {}, change: { do: "delete" } } as never)).ok).toBe(false);
    expect((await bulkUpdate(a.actor, { target: { ids: [mine] }, change: { do: "owner", ownerId: b.owner.id } })).ok).toBe(false);
    const [pipeB] = await listPipelines(b.actor);
    expect((await bulkUpdate(a.actor, { target: { ids: [mine] }, change: { do: "deal", pipelineId: pipeB.id, stageId: pipeB.stages[0].id } })).ok).toBe(false);
    const rep = await addMember(a.actor, "sales", "Rep One");
    expect((await bulkUpdate(rep.actor, { target: { ids: [mine] }, change: { do: "delete" } })).ok).toBe(false);
    await bulkUpdate.orThrow(a.actor, { target: { ids: [mine, theirs] }, change: { do: "delete" } });
    expect(await row(mine)).toBeUndefined();
    expect(await row(theirs)).toBeDefined();
  });

  it("merges duplicates, moving history and keeping every do-not-contact", async () => {
    const a = await createAgency();
    const keep = await add(a, { company: "Island HVAC", email: "dana@island.test", phone: "902-555-0121" });
    const drop = await add(a, { company: "Island Heating", email: "Dana@island.test", phone: "902-555-0122", contactName: "Dana Smith" });
    await logCall.orThrow(a.actor, { prospectId: drop, outcome: "voicemail" } as never);
    await addNote.orThrow(a.actor, { prospectId: drop, body: "Nice person" });
    await createDeal.orThrow(a.actor, { prospectId: drop, monthly: "300" });
    await setConsent.orThrow(a.actor, { id: drop, basis: null, dndEmail: true, dndSms: false });
    const groups = await findDuplicates(a.actor);
    expect(groups).toHaveLength(1);
    expect(groups[0].why).toBe("Same email");
    await mergeProspects.orThrow(a.actor, { keepId: keep, dropId: drop });
    expect(await row(drop)).toBeUndefined();
    expect(await row(keep)).toMatchObject({ company: "Island HVAC", contactName: "Dana Smith", phone: "9025550121", attempts: 1, dndEmail: true });
    expect(await deals(keep)).toHaveLength(1);
    const d = await prospectDetail(a.actor, keep);
    expect(d.timeline.some((t) => t.body === "Nice person")).toBe(true);
    expect(d.timeline.some((t) => t.type === "call")).toBe(true);
  });

  it("a call clears the callback reminder but leaves other to-dos", async () => {
    const a = await createAgency();
    const id = await add(a, { phone: "902-555-0131" });
    await addProspectTask.orThrow(a.actor, { prospectId: id, title: "Send case study", assigneeId: null });
    await logCall.orThrow(a.actor, { prospectId: id, outcome: "callback", callbackAt: new Date(Date.now() + 86400_000).toISOString() } as never);
    await logCall.orThrow(a.actor, { prospectId: id, outcome: "no_answer" } as never);
    const open = (await systemDb().select().from(tasks).where(and(eq(tasks.organizationId, a.organizationId), eq(tasks.entityId, id)))).filter((t) => !t.completedAt);
    expect(open.map((t) => t.title)).toEqual(["Send case study"]);
  });

  it("knows when an automatic message is allowed", () => {
    const base = { consentAt: new Date("2026-01-01"), dndEmail: false, dndSms: false };
    const now = new Date("2026-08-01");
    expect(maySendAutomatically("email", { ...base, consentBasis: null }, now).ok).toBe(false);
    expect(maySendAutomatically("email", { ...base, consentBasis: "published" }, now).ok).toBe(true);
    expect(maySendAutomatically("sms", { ...base, consentBasis: "published" }, now).ok).toBe(false);
    expect(maySendAutomatically("sms", { ...base, consentBasis: "express" }, now).ok).toBe(true);
    expect(maySendAutomatically("sms", { ...base, consentBasis: "express", dndSms: true }, now).ok).toBe(false);
    expect(maySendAutomatically("email", { ...base, consentBasis: "inquiry" }, now).ok).toBe(false);
    expect(maySendAutomatically("email", { ...base, consentBasis: "customer" }, now).ok).toBe(true);
  });
});

describe("outbound pipelines", () => {
  it("booking a meeting makes a deal, and the prospect's stage follows its deals", async () => {
    const a = await createAgency();
    const id = await add(a, { phone: "902-555-0141" });
    await logCall.orThrow(a.actor, { prospectId: id, outcome: "no_answer" } as never);
    expect(await deals(id)).toHaveLength(0);
    await logCall.orThrow(a.actor, { prospectId: id, outcome: "meeting", monthly: "500" } as never);
    const [d] = await deals(id);
    const [pipe] = await listPipelines(a.actor);
    expect(pipe.stages.map((s) => s.name)).toEqual(["Interested", "Meeting booked", "Proposal sent"]);
    expect(d.stageId).toBe(pipe.stages[1].id);
    await moveDeal.orThrow(a.actor, { id: d.id, stageId: pipe.stages[2].id });
    expect((await row(id)).stage).toBe("proposal");
    await moveDeal.orThrow(a.actor, { id: d.id, status: "won" });
    expect(await row(id)).toMatchObject({ stage: "won", nextCallAt: null });
    // An add-on for a client doesn't stop them being a client.
    await createDeal.orThrow(a.actor, { prospectId: id, name: "Add-on", monthly: "100" });
    expect((await row(id)).stage).toBe("won");
    expect(await pipelineBoard(a.actor, pipe.id)).toHaveLength(2);
    const other = await add(a, { company: "No Thanks Ltd", phone: "902-555-0142" });
    await logCall.orThrow(a.actor, { prospectId: other, outcome: "not_interested" } as never);
    expect(await row(other)).toMatchObject({ stage: "lost", lostReason: "Not interested" });
    expect(await deals(other)).toHaveLength(0);
    await setProspectStage.orThrow(a.actor, { id: other, stage: "won", monthly: "50" });
    expect((await deals(other))[0]).toMatchObject({ status: "won", monthlyCents: 5000 });
  });

  it("protects stages and pipelines that hold deals", async () => {
    const a = await createAgency();
    const id = await add(a, { phone: "902-555-0151" });
    const [pipe] = await listPipelines(a.actor);
    await createDeal.orThrow(a.actor, { prospectId: id, stageId: pipe.stages[1].id });
    const stages = pipe.stages.map((s) => ({ id: s.id, name: s.name, color: s.color, probability: s.probability, role: s.role as "contacted" }));
    const r = await savePipeline(a.actor, { id: pipe.id, name: "Sales", stages: stages.filter((_, i) => i !== 1) });
    expect(r.ok).toBe(false);
    await savePipeline.orThrow(a.actor, { id: pipe.id, name: "New business", stages: [stages[1], { name: "Demo done", color: "#112233", probability: 50, role: "meeting" }] });
    expect((await listPipelines(a.actor))[0].stages.map((s) => s.name)).toEqual(["Meeting booked", "Demo done"]);
    expect((await archivePipeline(a.actor, { id: pipe.id })).ok).toBe(false);
  });

  it("an ordinary business gets nothing", async () => {
    const o = await createOrgWithOwner();
    await expect(listPipelines(o.actor)).rejects.toThrow(/not found/i);
    await expect(exportProspects(o.actor, {})).rejects.toThrow(/not found/i);
    expect((await saveView(o.actor, { name: "x", rules: [{ field: "city", op: "is", value: "x" }] })).ok).toBe(false);
    expect((await savePipeline(o.actor, { name: "x", stages: [{ name: "a", color: "#000000", probability: 1, role: "contacted" }] })).ok).toBe(false);
  });
});
