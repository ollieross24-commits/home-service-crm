import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq, inArray, sql } from "drizzle-orm";
import { systemDb, withTenant } from "@/server/db/client";
import { conversations, files, memberships, messages, notifications, organizations, outboundDeals, outboundAdClicks, outboundAdResults, outboundFileRequests, outboundProspects, outboundWaitlist, outboundWorkflowRuns, tasks } from "@/server/db/schema";
import * as o from "@/server/domain/outbound";
import { getConversation, handleSmsEvent, listConversations, saveNumber, sendSms, unreadConversationCount, updateConversation } from "@/server/domain/inbox";
import { saveWebChat, startChat, visitorWrites } from "@/server/domain/webchat";
import { notifyAboutProspect } from "@/server/domain/notifications";
import { globalSearch } from "@/server/domain/search";
import { processEvents } from "@/server/events/processor";
import { addCourseMember, courseDetail, saveCourse } from "@/server/domain/courses";
import { assertTheirs } from "@/server/domain/_core/command";
import { loadActor } from "@/server/auth/context";
import type { Actor } from "@/server/domain/_core/actor";
import { newLesson, newSection } from "@/lib/courses";
import { DEFAULT_WEB_CHAT } from "@/lib/web-chat";
import { newStep, type Step } from "@/lib/outbound-workflows";
import { setSmsProviderForTests, type SmsProvider } from "@/server/integrations/sms";
import { createAgency } from "../support/agency";
import { addMember } from "../support/factories";

vi.mock("resend", () => ({ Resend: class { emails = { send: async () => ({ data: { id: `re_${Math.random()}` }, error: null }) }; } }));

const rnd = () => String(Math.floor(2000000 + Math.random() * 7999999));
beforeEach(() => setSmsProviderForTests({ name: "quo", isConfigured: () => true, send: async () => ({ providerMessageId: `AC${Math.random()}`, status: "queued" }), parseWebhook: () => { throw new Error("unused"); } } as unknown as SmsProvider));
afterEach(() => setSmsProviderForTests(null));

const me = async (a: Actor): Promise<Actor> => (await loadActor(a.userId!, a.organizationId))!;
const ownerOf = async (id: string) => (await systemDb().select({ w: outboundProspects.ownerId }).from(outboundProspects).where(eq(outboundProspects.id, id)))[0].w;

async function setup() {
  const a = await createAgency(`Sharing ${rnd()}`);
  const line = `902${rnd()}`;
  await saveNumber.orThrow(a.actor, { phone: line, providerNumberId: "PN1", label: "Main" });
  const add = async (company = "Island HVAC", v: Record<string, unknown> = {}) => (await o.addProspect.orThrow(a.actor, { company, phone: `902${rnd()}`, email: `p${rnd()}@x.test`, contactName: "Dana Smith", ...v } as never)).id;
  const [ann, ben, cy] = [(await addMember(a.actor, "sales", "Ann")).actor, (await addMember(a.actor, "sales", "Ben")).actor, (await addMember(a.actor, "sales", "Cy")).actor];
  const texts = (from: string, body: string) => handleSmsEvent("quo", { kind: "inbound", eventId: `EV${Math.random()}`, providerMessageId: `AC${Math.random()}`, from: `+1${from}`, to: `+1${line}`, body, media: [], at: new Date() } as never, {});
  return { ...a, add, ann, ben, cy, texts };
}
type S = Awaited<ReturnType<typeof setup>>;

describe("sharing out", () => {
  const turns = async (s: S, userIds: string[], free = false) => {
    const steps = [{ ...newStep("owner"), userIds, free } as Step];
    const { id } = await o.saveWorkflow.orThrow(s.actor, { name: "New leads", trigger: { type: "tag", value: "lead", rules: [] }, steps, again: true, stopOnReply: false, stopOnBooked: false } as never);
    await o.switchWorkflow.orThrow(s.actor, { id, on: true });
    const next = async (p?: string) => {
      const id = p ?? (await s.add());
      await o.setTags.orThrow(s.actor, { id, add: [], remove: ["lead"] });
      await o.setTags.orThrow(s.actor, { id, add: ["lead"] });
      await processEvents();
      return ownerOf(id);
    };
    return { id, next };
  };

  it("hands new prospects round in turn, passes over whoever left, and lets a new person wait their turn", async () => {
    const s = await setup();
    const [a, b, c] = [s.ann.userId!, s.ben.userId!, s.cy.userId!];
    const w = await turns(s, [a, b, c]);
    expect([await w.next(), await w.next(), await w.next(), await w.next()]).toEqual([a, b, c, a]);
    await systemDb().update(memberships).set({ status: "deactivated" }).where(and(eq(memberships.userId, b), eq(memberships.organizationId, s.organizationId)));
    expect([await w.next(), await w.next(), await w.next()]).toEqual([c, a, c]);
    await systemDb().update(memberships).set({ status: "deactivated" }).where(and(inArray(memberships.userId, [a, c]), eq(memberships.organizationId, s.organizationId)));
    expect(await w.next()).toBe(s.owner.id);
    const runs = await systemDb().select({ log: outboundWorkflowRuns.log }).from(outboundWorkflowRuns).where(eq(outboundWorkflowRuns.workflowId, w.id));
    expect(runs.flatMap((r) => r.log.map((l) => l.text)).filter((t) => t.startsWith("Not given")).length).toBe(1);
  });

  it("two at the same moment go to two people, and somebody's own prospect can be left alone", async () => {
    const s = await setup();
    const w = await turns(s, [s.ann.userId!, s.ben.userId!]);
    const ps = await Promise.all([s.add(), s.add(), s.add(), s.add()]);
    await Promise.all(ps.map((id) => o.setTags.orThrow(s.actor, { id, add: ["lead"] })));
    await Promise.all([processEvents(), processEvents()]);
    const got = await Promise.all(ps.map(ownerOf));
    expect(got.filter((g) => g === s.ann.userId)).toHaveLength(2);
    expect(got.filter((g) => g === s.ben.userId)).toHaveLength(2);
    const free = await turns(s, [s.ann.userId!], true);
    await o.switchWorkflow.orThrow(s.actor, { id: w.id, on: false });
    expect(await free.next()).toBe(s.owner.id);
  });

  it("splits a group evenly, and open deals go along while won ones stay", async () => {
    const s = await setup();
    const ps: string[] = [];
    for (let i = 0; i < 7; i++) ps.push(await s.add(`Shop ${i}`));
    const { id: open } = await o.createDeal.orThrow(s.actor, { prospectId: ps[0], ownerId: s.owner.id, monthly: "100" });
    const { id: won } = await o.createDeal.orThrow(s.actor, { prospectId: ps[0], ownerId: s.owner.id, monthly: "100" });
    await o.moveDeal.orThrow(s.actor, { id: won, status: "won" });
    const { id: bens } = await o.createDeal.orThrow(s.actor, { prospectId: ps[0], ownerId: s.ben.userId, monthly: "100" });
    expect(await o.bulkUpdate.orThrow(s.actor, { target: { ids: ps }, change: { do: "share", userIds: [s.ann.userId!, s.ben.userId!, s.cy.userId!, s.ann.userId!] } })).toEqual({ changed: 7, matched: 7 });
    const got = await Promise.all(ps.map(ownerOf));
    expect([s.ann, s.ben, s.cy].map((x) => got.filter((g) => g === x.userId).length)).toEqual([3, 2, 2]);
    const deals = new Map((await systemDb().select().from(outboundDeals).where(eq(outboundDeals.prospectId, ps[0]))).map((d) => [d.id, d.ownerId]));
    expect([deals.get(open), deals.get(won), deals.get(bens)]).toEqual([s.ann.userId, s.owner.id, s.ben.userId]);
    await expect(o.bulkUpdate.orThrow(s.actor, { target: { ids: ps }, change: { do: "share", userIds: [] } })).rejects.toThrow(/Choose who/);
    const other = await createAgency(`Other ${rnd()}`);
    await expect(o.bulkUpdate.orThrow(s.actor, { target: { ids: ps }, change: { do: "share", userIds: [other.owner.id] } })).rejects.toThrow(/active team/);
    await o.setOwner.orThrow(s.actor, { id: ps[0], ownerId: "" });
    expect(await ownerOf(ps[0])).toBeNull();
    expect((await o.prospectDetail(s.actor, ps[0])).timeline.map((t) => t.title)).toContain("Has no owner now");
  });
});

/** A prospect of Ann's with something in every place, all of it saying "Zanzibar". */
async function annsProspect(s: S) {
  const db = systemDb();
  const org = s.organizationId;
  const phone = `902${rnd()}`;
  const id = await s.add("Zanzibar Plumbing", { contactName: "Zanzibar Zoe", phone, email: `zanzibar${rnd()}@x.test` });
  await o.setOwner.orThrow(s.actor, { id, ownerId: s.ann.userId! });
  const ids: Record<string, string> = { outbound_prospects: id };
  ids.outbound_notes = (await o.addNote.orThrow(s.ann, { prospectId: id, body: "Zanzibar note" })).id;
  ids.outbound_deals = (await o.createDeal.orThrow(s.ann, { prospectId: id, name: "Zanzibar deal", ownerId: s.ann.userId, monthly: "500" })).id;
  ids.outbound_people = (await o.savePerson.orThrow(s.ann, { prospectId: id, name: "Zanzibar Zed", phone: `902${rnd()}` } as never)).id;
  await o.logCall.orThrow(s.ann, { prospectId: id, outcome: "no_answer", notes: "Zanzibar call" } as never);
  await o.addProspectTask.orThrow(s.ann, { prospectId: id, title: "Zanzibar to-do" } as never);
  await s.texts(phone, "Zanzibar here, call me");
  const [conv] = await db.select().from(conversations).where(eq(conversations.prospectId, id));
  ids.conversations = conv.id;
  ids.messages = (await db.select().from(messages).where(eq(messages.conversationId, conv.id)))[0].id;
  ids.tasks = (await db.select().from(tasks).where(eq(tasks.entityId, id)))[0].id;
  await o.askForFiles.orThrow(s.ann, { prospectId: id, what: "Zanzibar logo" });
  ids.outbound_file_requests = (await db.select().from(outboundFileRequests).where(eq(outboundFileRequests.prospectId, id)))[0].id;
  const [click] = await db.insert(outboundAdClicks).values({ organizationId: org, prospectId: id, kind: "gclid", clickId: "ZanzibarClick1", clickedAt: new Date() }).returning();
  ids.outbound_ad_clicks = click.id;
  ids.outbound_ad_results = (await db.insert(outboundAdResults).values({ organizationId: org, prospectId: id, adClickId: click.id, site: "google", goal: "lead", ref: click.id, happenedAt: new Date() }).returning())[0].id;
  const { id: typeId } = await o.saveBookingType.orThrow(s.actor, { name: "Workshop", minutes: 60, stepMinutes: 60, how: "video", place: "https://meet.example.test/x", hostIds: [s.owner.id], hours: { mon: [["09:00", "17:00"]] }, seats: 2 } as never);
  ids.outbound_waitlist = (await db.insert(outboundWaitlist).values({ organizationId: org, typeId, prospectId: id, startsAt: new Date(Date.now() + 86400_000), timezone: "America/Toronto" }).returning())[0].id;
  ids.files = (await db.insert(files).values({ organizationId: org, storageKey: `x/${rnd()}`, filename: "zanzibar.pdf", contentType: "application/pdf", sizeBytes: 3, entityType: "prospect", entityId: id } as never).returning({ id: files.id }))[0].id;
  return { id, phone, ids };
}

/** Every table that says which prospect a row is about. */
const tied = async () => (await systemDb().execute<{ t: string }>(sql`select table_name as t from information_schema.columns where table_schema = 'public' and column_name = 'prospect_id' order by 1`)).map((r) => r.t);
const switchOn = (s: S) => o.setOwnProspectsOnly.orThrow(s.actor, { on: true });

describe("callers only see their own prospects", () => {
  it("covers every table that's about a prospect, also ones added later", async () => {
    const tables = await tied();
    expect(tables.length).toBeGreaterThan(15);
    const covered = (await systemDb().execute<{ t: string }>(sql`select tablename as t from pg_policies where policyname = 'only_mine' and permissive = 'RESTRICTIVE' and cmd = 'SELECT'`)).map((r) => r.t);
    // The history of changes is covered too, but nobody can change it, so nothing checks its ids on the way in.
    expect(covered.splice(covered.indexOf("audit_logs"), 1)).toEqual(["audit_logs"]);
    expect(covered.sort()).toEqual([...tables, "outbound_prospects", "tasks", "files", "messages", "conversation_notes"].sort());
    const [{ src }] = await systemDb().execute<{ src: string }>(sql`select prosrc as src from pg_proc where proname = 'app_not_theirs'`);
    for (const t of covered) expect(src, `${t} is checked on the way in`).toMatch(new RegExp(`FROM ${t}\\b`));
  });

  it("is off until somebody who runs the settings turns it on, and never limits people who see reports", async () => {
    const s = await setup();
    await annsProspect(s);
    expect((await me(s.ben)).ownProspectsOnly).toBe(false);
    expect((await o.listProspects(await me(s.ben), {})).total).toBe(1);
    await expect(o.setOwnProspectsOnly.orThrow(s.ben, { on: true })).rejects.toThrow();
    await switchOn(s);
    expect((await o.listProspects(await me(s.ben), {})).total).toBe(0);
    expect((await o.listProspects(await me(s.ann), {})).total).toBe(1);
    expect((await o.listProspects(await me(s.actor), {})).total).toBe(1);
    const office = (await addMember(s.actor, "office", "Olga")).actor;
    expect((await me(office)).ownProspectsOnly).toBe(false);
    expect(await o.whoSeesWhat(s.actor)).toMatchObject({ on: true, own: ["Ann", "Ben", "Cy"] });
    await o.setOwnProspectsOnly.orThrow(s.actor, { on: false });
    expect((await o.listProspects(await me(s.ben), {})).total).toBe(1);
  });

  it("shows nothing of somebody else's prospect in any list, search, count or page", async () => {
    const s = await setup();
    const z = await annsProspect(s);
    await switchOn(s);
    const [ann, ben] = [await me(s.ann), await me(s.ben)];
    const [pipe] = await o.listPipelines(s.actor);
    const reads: [string, (a: Actor) => Promise<unknown>][] = [
      ["list", (a) => o.listProspects(a, {})],
      ["search in the list", (a) => o.listProspects(a, { q: "Zanzibar" })],
      ["home", (a) => o.outboundHome(a)],
      ["dialer", (a) => o.dialerQueue(a)],
      ["pipeline", (a) => o.pipelineBoard(a, pipe.id)],
      ["duplicates", (a) => o.findDuplicates(a)],
      ["tags", (a) => o.listTags(a)],
      ["meetings", (a) => o.listBookings(a)],
      ["orders", (a) => o.listOrders(a)],
      ["ad results", (a) => o.adResults(a, 30)],
      ["subscriptions", (a) => o.listSubscriptions(a)],
      ["proposals", (a) => o.listProposals(a)],
      ["inbox", (a) => listConversations(a, {} as never)],
      ["search", (a) => globalSearch(a, "Zanzibar")],
    ];
    for (const [name, read] of reads) expect(JSON.stringify(await read(ben)), name).not.toMatch(/zanzibar/i);
    for (const name of ["list", "home", "pipeline", "inbox", "search"]) expect(JSON.stringify(await reads.find((r) => r[0] === name)![1](ann)), `${name} for Ann`).toMatch(/zanzibar/i);
    expect((await o.outboundHome(ben)).pipe).toMatchObject({ total: 0, ready: 0 });
    expect(await unreadConversationCount(ben)).toBe(0);
    expect(await o.previewBulk(ben, { audience: { q: "Zanzibar" } } as never, "sms")).toEqual({ ok: 0, skipped: [], odd: [] });
    await expect(o.prospectDetail(ben, z.id)).rejects.toThrow(/Prospect/);
    await expect(getConversation(ben, z.ids.conversations)).rejects.toThrow(/Conversation/);
    expect((await getConversation(ann, z.ids.conversations)).messages).toHaveLength(1);
    // Straight from the database, table by table.
    for (const [t, id] of Object.entries(z.ids)) {
      const count = (a: Actor) => withTenant({ organizationId: a.organizationId, userId: a.userId, onlyMine: a.ownProspectsOnly }, async (tx) => (await tx.execute<{ n: number }>(sql`select count(*)::int as n from ${sql.identifier(t)} where id = ${id}`))[0].n);
      expect([t, await count(ben), await count(ann)]).toEqual([t, 0, 1]);
    }
  });

  it("refuses every change to it, by its own id or the id of anything attached", async () => {
    const s = await setup();
    const z = await annsProspect(s);
    await switchOn(s);
    const [ann, ben] = [await me(s.ann), await me(s.ben)];
    const mine = await s.add("Bens Bikes");
    await o.setOwner.orThrow(s.actor, { id: mine, ownerId: ben.userId! });
    const i = z.ids;
    const tries: [string, () => Promise<unknown>][] = [
      ["take it", () => o.setOwner.orThrow(ben, { id: z.id, ownerId: ben.userId! })],
      ["edit", () => o.updateProspect.orThrow(ben, { id: z.id, company: "Mine now" } as never)],
      ["dnc", () => o.setProspectDnc.orThrow(ben, { id: z.id, dnc: true } as never)],
      ["call", () => o.logCall.orThrow(ben, { prospectId: z.id, outcome: "no_answer" } as never)],
      ["note", () => o.addNote.orThrow(ben, { prospectId: z.id, body: "Hi" })],
      ["tag", () => o.setTags.orThrow(ben, { id: z.id, add: ["x"] })],
      ["to-do", () => o.addProspectTask.orThrow(ben, { prospectId: z.id, title: "Hi" } as never)],
      ["finish to-do", () => o.finishProspectTask.orThrow(ben, { id: i.tasks, done: true } as never)],
      ["deal", () => o.createDeal.orThrow(ben, { prospectId: z.id, ownerId: ben.userId })],
      ["move deal", () => o.moveDeal.orThrow(ben, { id: i.outbound_deals, status: "won" })],
      ["delete deal", () => o.deleteDeal.orThrow(ben, { id: i.outbound_deals })],
      ["person", () => o.deletePerson.orThrow(ben, { id: i.outbound_people })],
      ["message", () => o.messageProspect(ben, { prospectId: z.id, channel: "sms", body: "Hi" } as never)],
      ["merge", () => o.mergeProspects.orThrow(ben, { keepId: mine, dropId: z.id } as never)],
      ["bulk by id", () => o.bulkUpdate.orThrow(ben, { target: { ids: [mine, z.id] }, change: { do: "tag", tag: "x" } })],
      ["close conversation", () => updateConversation.orThrow(ben, { id: i.conversations, status: "closed" })],
      ["take conversation", () => updateConversation.orThrow(ben, { id: i.conversations, assignedTo: ben.userId })],
      ["file", () => o.deleteProspectFile(ben, i.files)],
    ];
    for (const [name, run] of tries) await expect(run(), name).rejects.toThrow(/Prospect|find|found/i);
    expect(await sendSms(ben, { conversationId: i.conversations, body: "Hi" })).toMatchObject({ ok: false });
    expect(await sendSms(ben, { phone: z.phone, body: "Hi" })).toMatchObject({ ok: false, error: { message: expect.stringContaining("Somebody else on your team") } });
    for (const id of Object.values(i)) expect((await withTenant({ organizationId: s.organizationId, userId: ben.userId }, (tx) => tx.execute<{ h: boolean }>(sql`select app_not_theirs(${ben.userId}, array[${id}]::uuid[]) as h`)))[0].h).toBe(true);
    // Everyone who matches means everyone of theirs.
    expect(await o.bulkUpdate.orThrow(ben, { target: { audience: {} } as never, change: { do: "tag", tag: "bens" } })).toEqual({ changed: 1, matched: 1 });
    await o.setTags.orThrow(ann, { id: z.id, add: ["fine"] });
    expect((await o.prospectDetail(ann, z.id)).prospect).toMatchObject({ company: "Zanzibar Plumbing", tags: ["fine"], ownerId: ann.userId });
  });

  it("lets them take a free one and let theirs go, but not hand them out or change workflows", async () => {
    const s = await setup();
    const free = await s.add("Free Fences");
    await o.setOwner.orThrow(s.actor, { id: free, ownerId: "" });
    await switchOn(s);
    const [ann, ben] = [await me(s.ann), await me(s.ben)];
    expect((await o.listProspects(ben, {})).total).toBe(1);
    await o.setOwner.orThrow(ben, { id: free, ownerId: ben.userId! });
    expect((await o.listProspects(ann, {})).total).toBe(0);
    await expect(o.setOwner.orThrow(ben, { id: free, ownerId: ann.userId! })).rejects.toThrow(/take a prospect yourself/);
    await expect(o.bulkUpdate.orThrow(ben, { target: { ids: [free] }, change: { do: "owner", ownerId: ann.userId! } })).rejects.toThrow(/take a prospect yourself/);
    await expect(o.bulkUpdate.orThrow(ben, { target: { ids: [free] }, change: { do: "share", userIds: [ben.userId!, ann.userId!] } })).rejects.toThrow(/take a prospect yourself/);
    await expect(o.saveWorkflow.orThrow(ben, { name: "All mine", trigger: { type: "manual", value: "", rules: [] }, steps: [], again: false, stopOnReply: true, stopOnBooked: true } as never)).rejects.toThrow(/everybody's prospects/);
    await o.setOwner.orThrow(ben, { id: free, ownerId: "" });
    expect((await o.listProspects(ann, {})).total).toBe(1);
  });

  it("opens up with a to-do, an open deal or a conversation, and closes again after", async () => {
    const s = await setup();
    const z = await annsProspect(s);
    await switchOn(s);
    const ben = await me(s.ben);
    const sees = async () => (await o.listProspects(ben, {})).total === 1;
    expect(await sees()).toBe(false);
    await o.addProspectTask.orThrow(s.actor, { prospectId: z.id, title: "Send the price", assigneeId: ben.userId } as never);
    expect(await sees()).toBe(true);
    const [t] = await systemDb().select().from(tasks).where(and(eq(tasks.entityId, z.id), eq(tasks.assigneeId, ben.userId!)));
    await o.finishProspectTask.orThrow(ben, { id: t.id, done: true } as never);
    expect(await sees()).toBe(false);
    const d = await o.createDeal.orThrow(s.actor, { prospectId: z.id, ownerId: ben.userId });
    expect(await sees()).toBe(true);
    await o.moveDeal.orThrow(ben, { id: d.id, status: "lost" });
    expect(await sees()).toBe(false);
    await updateConversation.orThrow(s.actor, { id: z.ids.conversations, assignedTo: ben.userId });
    expect(await sees()).toBe(true);
  });

  it("doesn't say whose number it is, and numbers still count what they did themselves", async () => {
    const s = await setup();
    const z = await annsProspect(s);
    await switchOn(s);
    const [ann, ben] = [await me(s.ann), await me(s.ben)];
    const add = (a: Actor) => o.addProspect.orThrow(a, { company: "Copy", phone: z.phone } as never);
    await expect(add(ben)).rejects.toThrow("Somebody on your team already has that number.");
    await expect(add(ann)).rejects.toThrow("Zanzibar Plumbing already has that number.");
    // Ann's call still counts for her after the prospect went to Ben, and Ben's home doesn't count it.
    await o.setOwner.orThrow(s.actor, { id: z.id, ownerId: ben.userId! });
    await o.moveDeal.orThrow(s.actor, { id: z.ids.outbound_deals, status: "lost" });
    await o.finishProspectTask.orThrow(s.actor, { id: z.ids.tasks, done: true } as never);
    expect((await o.listProspects(ann, {})).total).toBe(0);
    const [a, b] = [await o.outboundHome(ann), await o.outboundHome(ben)];
    expect([a.today.dials, b.today.dials]).toEqual([1, 0]);
    expect(a.team.find((t) => t.id === ann.userId)?.dials).toBe(1);
    expect((await o.outboundReport(ann, 30, null)).now.calls).toBe(1);
  });

  it("holds for people found by what's typed or listed instead of by id", async () => {
    const s = await setup();
    const z = await annsProspect(s);
    const email = `zoe${rnd()}@x.test`;
    await systemDb().update(outboundProspects).set({ email, city: null, dndSms: false }).where(eq(outboundProspects.id, z.id));
    const { id: courseId } = await saveCourse.orThrow(s.actor, { title: "Lead school", summary: "", coverId: "", open: true, forClients: false, inOrder: false, passPercent: 80, certificate: false, tag: "", talk: true, sections: [newSection("Start", [{ ...newLesson("First lesson"), id: "aaaa", body: "Words" }])] });
    await switchOn(s);
    const [ann, ben] = [await me(s.ann), await me(s.ben)];
    await expect(addCourseMember.orThrow(ben, { courseId, name: "", email })).rejects.toThrow(/Somebody else on your team/);
    expect((await addCourseMember.orThrow(ann, { courseId, name: "", email })).name).toMatch(/Zanzibar/);
    expect(JSON.stringify(await courseDetail(ben, courseId))).not.toMatch(/zanzibar/i);
    // An import by Ben fills in nothing on Ann's prospect. Ann's own import does.
    const city = async () => (await systemDb().select({ c: outboundProspects.city }).from(outboundProspects).where(eq(outboundProspects.id, z.id)))[0].c;
    const bring = async (a: Actor) => {
      const { id } = await o.startImport.orThrow(a, { name: "List", columns: ["company", "email", "city"], fill: true } as never);
      return o.importRows.orThrow(a, { id, from: 0, rows: [["Zanzibar Plumbing", email, "Moncton"]] });
    };
    expect(await bring(ben)).toMatchObject({ already: 1, filled: 0 });
    expect(await city()).toBeNull();
    expect(await bring(ann)).toMatchObject({ filled: 1 });
    expect(await city()).toBe("Moncton");
    // Ids written another way are the same ids.
    for (const id of [z.id.toUpperCase(), z.id.replaceAll("-", ""), `{${z.id}}`]) await expect(withTenant({ organizationId: s.organizationId, userId: ben.userId }, (tx) => assertTheirs(tx, ben, { deep: [{ id }] }))).rejects.toThrow(/Prospect/);
    await withTenant({ organizationId: s.organizationId, userId: ann.userId }, (tx) => assertTheirs(tx, ann, { deep: [{ id: z.id }] }));
  });

  it("doesn't let them stop a bulk text to other people's prospects, or see who gets it", async () => {
    const s = await setup();
    const z = await annsProspect(s);
    await o.setConsent.orThrow(s.actor, { id: z.id, basis: "express", note: "Said yes", at: "2026-12-01", dndEmail: false, dndSms: false });
    const { id } = await o.sendBulk.orThrow(s.actor, { target: { ids: [z.id] }, name: "Winter", channel: "sms", subject: "", body: "Hello", sendAt: new Date(Date.now() + 3_600_000).toISOString() } as never);
    await switchOn(s);
    const [ann, ben] = [await me(s.ann), await me(s.ben)];
    expect(await o.bulkPeople(ben, id)).toEqual([]);
    expect(await o.bulkPeople(ann, id)).toHaveLength(1);
    await expect(o.cancelBulk.orThrow(ben, { id })).rejects.toThrow(/other people's prospects/);
    expect(await o.cancelBulk.orThrow(ann, { id })).toEqual({ stopped: 1 });
  });

  it("only alerts people who may see the prospect", async () => {
    const s = await setup();
    const z = await annsProspect(s);
    await saveWebChat.orThrow(s.actor, { ...DEFAULT_WEB_CHAT, enabled: true } as never);
    await switchOn(s);
    const db = systemDb();
    const told = async (like: string) => (await db.select({ u: notifications.userId }).from(notifications).where(and(eq(notifications.organizationId, s.organizationId), sql`${notifications.body} like ${`%${like}%`}`))).map((n) => n.u);
    await s.texts(z.phone, "Second text");
    expect(await told("Second text")).toEqual(expect.arrayContaining([s.ann.userId, s.owner.id]));
    expect(await told("Second text")).not.toContain(s.ben.userId);
    const [org] = await db.select().from(organizations).where(eq(organizations.id, s.organizationId));
    const { key } = await startChat(org.slug, { name: "Zoe", contact: z.phone, body: "First chat line" }, `10.1.${Math.floor(Math.random() * 255)}.${Math.floor(Math.random() * 255)}`);
    expect(await told("First chat line")).toContain(s.ann.userId);
    expect(await told("First chat line")).not.toContain(s.ben.userId);
    await db.update(conversations).set({ unreadCount: 0 }).where(eq(conversations.organizationId, s.organizationId));
    await visitorWrites(key, "Later chat line");
    expect(await told("Later chat line")).toContain(s.ann.userId);
    expect(await told("Later chat line")).not.toContain(s.ben.userId);
    // Ben wrote the email that's being answered, but the prospect is Ann's now.
    await notifyAboutProspect(s.organizationId, z.id, s.ben.userId, "leads.edit", { type: "outbound.reply", title: "Answer", body: "Emailed back" });
    expect((await told("Emailed back")).sort()).toEqual([s.ann.userId, s.owner.id].sort());
    await notifyAboutProspect(s.organizationId, z.id, s.ann.userId, "leads.edit", { type: "outbound.reply", title: "Answer", body: "Just for Ann" });
    expect(await told("Just for Ann")).toEqual([s.ann.userId]);
  });
});
