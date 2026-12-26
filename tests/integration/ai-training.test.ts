import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { and, eq } from "drizzle-orm";
import { systemDb, withTenant } from "@/server/db/client";
import { aiChats, aiNotes, aiProfiles, customers, jobs, messages, organizations } from "@/server/db/schema";
import { draftSocialPost, tryReply } from "@/server/domain/ai";
import { approve, ask, conversation, decline, newConversation } from "@/server/domain/ai/assistant";
import { businessBrief } from "@/server/domain/ai/brief";
import { aiOutlook, planChange, refreshOutlook } from "@/server/domain/ai/outlook";
import { askMore, deleteNote, keepFacts, readWebsite, saveAnswer, saveNote, skipQuestion, training } from "@/server/domain/ai/training";
import { createCustomer } from "@/server/domain/customers";
import { setupOrganization } from "@/server/domain/organizations";
import { upsertService } from "@/server/domain/pricebook";
import { saveNumber } from "@/server/domain/inbox";
import type { Actor } from "@/server/domain/_core/actor";
import { connectPersonalAi, setAiProviderForTests, type AiAsk, type AiCall, type AiChat } from "@/server/integrations/ai";
import { setSiteOpenerForTests } from "@/server/integrations/site-fetch";
import { setSmsProviderForTests } from "@/server/integrations/sms";
import { actorFor, addMember, createOrgWithOwner } from "../support/factories";
import { createAgency } from "../support/agency";

const KEY = { accountId: "a".repeat(32), token: "tok_" + "x".repeat(36) };
let asks: AiAsk[] = [];
let chats: AiChat[] = [];
let answers: string[] = [];
let turns: { text: string; calls: AiCall[] }[] = [];
let texts: { to: string; body: string }[] = [];
const call = (name: string, args: unknown): { text: string; calls: AiCall[] } => ({ text: "", calls: [{ id: crypto.randomUUID(), name, args }] });
const say = (text: string) => ({ text, calls: [] });

beforeEach(() => {
  asks = [];
  chats = [];
  answers = [];
  turns = [];
  texts = [];
  setAiProviderForTests({
    complete: async (_k, a) => (asks.push(a), answers.shift() ?? "Thanks for asking."),
    chat: async (_k, c) => (chats.push(structuredClone(c)), turns.shift() ?? say("Done looking.")),
  });
  setSmsProviderForTests({ name: "quo", isConfigured: () => true, send: async (m) => (texts.push({ to: m.to, body: m.body }), { providerMessageId: `AC${Math.random()}`, status: "sent" }), parseWebhook: () => ({ kind: "ignored", eventId: "x", type: "x" }) });
});
afterEach(() => {
  setAiProviderForTests(null);
  setSmsProviderForTests(null);
  setSiteOpenerForTests(null);
  vi.unstubAllGlobals();
});
const phone = () => `902${Math.floor(2000000 + Math.random() * 7999999)}`;

/** A Squall owner with a key, and a service business of theirs. */
async function owner(): Promise<{ actor: Actor; agency: Actor }> {
  const me = await createAgency("Head office");
  await connectPersonalAi(me.owner.id, KEY);
  asks = []; // Connecting tries the key once.
  const { organizationId } = await setupOrganization(me.owner.id, { name: "Clear View", province: "PE", timezone: "America/Halifax", industries: ["exterior_cleaning"] }, { additional: true });
  return { actor: await actorFor(me.owner.id, organizationId), agency: me.actor };
}

describe("training", () => {
  it("is closed to everyone without their own key, teammates included", async () => {
    const { actor } = await owner();
    await saveNote(actor, { body: "Gutters are $4 a foot" });
    const { actor: mate } = await addMember(actor, "admin", "Terry");
    const other = await createOrgWithOwner("Somebody else");
    for (const a of [mate, other.actor]) {
      for (const f of [() => training(a), () => saveNote(a, { body: "hello there" }), () => saveAnswer(a, { key: "services", body: "x" }), () => readWebsite(a, { url: "a.ca" }), () => askMore(a), () => ask(a, "hi"), () => conversation(a), () => refreshOutlook(a), () => tryReply(a, "How much is it?"), () => planChange(a, "ai0"), () => approve(a, "x")])
        await expect(f()).rejects.toThrow(/isn't switched on/);
      expect(await aiOutlook(a)).toBeNull();
    }
    expect(asks).toHaveLength(0);
  });

  it("keeps each business apart", async () => {
    const { actor, agency } = await owner();
    await saveAnswer(actor, { key: "area", body: "Charlottetown only" });
    const [n] = (await training(actor)).notes;
    expect((await training(agency)).notes).toHaveLength(0);
    expect((await businessBrief(agency)).text).not.toContain("Charlottetown only");
    await expect(deleteNote(agency, { id: n.id })).rejects.toThrow(/not found/i);
    await expect(saveNote(agency, { id: n.id, body: "changed" })).rejects.toThrow(/not found/i);
    // The database refuses it too, whatever the code asks for.
    await withTenant({ organizationId: agency.organizationId, userId: agency.userId }, async (tx) => {
      expect(await tx.select().from(aiNotes).where(eq(aiNotes.id, n.id))).toHaveLength(0);
      expect(await tx.select().from(aiProfiles).where(eq(aiProfiles.organizationId, actor.organizationId))).toHaveLength(0);
      expect(await tx.select().from(aiChats).where(eq(aiChats.organizationId, actor.organizationId))).toHaveLength(0);
    });
  });

  it("saves, changes, skips and deletes answers", async () => {
    const { actor } = await owner();
    await skipQuestion(actor, { key: "area" });
    expect((await training(actor)).skipped).toEqual(["area"]);
    await saveAnswer(actor, { key: "area", body: "PEI" });
    await saveAnswer(actor, { key: "area", body: "All of PEI" });
    const t = await training(actor);
    expect(t.skipped).toEqual([]);
    expect(t.notes.map((n) => [n.kind, n.key, n.body])).toEqual([["answer", "area", "All of PEI"]]);
    await expect(saveAnswer(actor, { key: "nope", body: "x" })).rejects.toThrow(/not found/i);
    await saveAnswer(actor, { key: "area", body: " " });
    expect((await training(actor)).notes).toHaveLength(0);
  });

  it("uses it in drafts, but keeps next year's plans inside", async () => {
    const { actor } = await owner();
    await saveAnswer(actor, { key: "next_year", body: "Hiring Dave in May" });
    await saveNote(actor, { body: "Never promise that rust comes out" });
    await draftSocialPost(actor, "We washed a barn today");
    expect(asks.at(-1)!.system).toContain("Never promise that rust comes out");
    expect(asks.at(-1)!.system).not.toContain("Dave");
    turns = [say("Hi")];
    await ask(actor, "What's next year like?");
    expect(JSON.stringify(chats.at(-1)!.turns)).toContain("Dave");
  });

  it("has a claim nobody made taken out, and passes on what's left", async () => {
    const { actor } = await owner();
    answers = ["Done in under a week with the latest technology.", "We washed a barn."];
    expect(await draftSocialPost(actor, "We washed a barn today")).toEqual({ text: "We washed a barn.", check: [] });
    expect(asks.at(-1)!.user).toContain('"under a week", "latest technology"');
    answers = ["Only $99 today.", "Still only $99."];
    expect((await draftSocialPost(actor, "We washed a barn today")).check).toEqual(["$99"]);
    answers = ["Yes, we're insured."];
    await saveAnswer(actor, { key: "trust", body: "Insured for $2 million" });
    expect((await tryReply(actor, "Are you insured?")).check).toEqual([]);
  });

  it("reads the website, keeps only what it says, and saves only what's ticked", async () => {
    const { actor } = await owner();
    const opened: string[] = [];
    setSiteOpenerForTests(async (raw) => {
      opened.push(raw);
      const body = raw.includes("pricing") ? "<p>Bungalows start at $180 and include the screens.</p>" : `<a href="/pricing">Pricing</a><a href="https://evil.test/pricing">x</a><p>We clean windows and gutters in Charlottetown and Stratford, all year round, for homes and shops.</p><p>${"Friendly people. ".repeat(6)}</p>`;
      return { ok: true, page: { html: body, url: raw.startsWith("http") ? raw : `https://${raw}/`, ms: 5, header: null } };
    });
    answers = [JSON.stringify({ facts: [{ topic: "prices", fact: "Bungalows start at $180 and include screens.", page: "/pricing" }, { topic: "prices", fact: "Bungalows start at $80.", page: "/pricing" }, { topic: "area", fact: "They clean windows in Charlottetown and Stratford.", page: "/made-up" }, null] })];
    const r = await readWebsite(actor, { url: "clearview.ca" });
    expect(opened).toEqual(["clearview.ca", "https://clearview.ca/pricing"]);
    expect(r.facts).toEqual([{ topic: "prices", fact: "Bungalows start at $180 and include screens.", page: "/pricing" }, { topic: "area", fact: "They clean windows in Charlottetown and Stratford.", page: null }]);
    expect((await training(actor)).notes).toHaveLength(0);
    await keepFacts(actor, { facts: [r.facts[0]], website: r.website, pages: r.pages });
    await keepFacts(actor, { facts: [r.facts[0]], website: r.website, pages: r.pages });
    const t = await training(actor);
    expect(t.notes.map((n) => n.body)).toEqual(["Bungalows start at $180 and include screens."]);
    expect(t.sitePages).toHaveLength(2);
    expect((await businessBrief(actor)).text).toContain("$180");
    await expect(readWebsite(actor, { url: "facebook.com/clearview" })).rejects.toThrow(/Facebook page/);
    await expect(readWebsite(actor, { pasted: "short" })).rejects.toThrow(/too short/);
  });

  it("asks more once it knows a little", async () => {
    const { actor } = await owner();
    await expect(askMore(actor)).rejects.toThrow(/Answer a few/);
    for (const key of ["services", "area", "prices"]) await saveAnswer(actor, { key, body: `About ${key}` });
    answers = [JSON.stringify({ questions: [{ question: "Do you clean skylights?", why: "People ask" }, { question: "Do you clean skylights?", why: "" }] })];
    await askMore(actor);
    const q = (await training(actor)).questions.filter((x) => x.more);
    expect(q.length).toBeGreaterThan(0);
    await saveAnswer(actor, { key: q[0].key, body: "Yes, from the ground" });
    expect((await businessBrief(actor)).text).toContain("Do you clean skylights? Yes, from the ground");
  });
});

describe("the projection", () => {
  it("starts from what the owner said, and never from an amount the AI wrote", async () => {
    const { actor } = await owner();
    await expect(refreshOutlook(actor)).rejects.toThrow(/Tell the AI/);
    await saveAnswer(actor, { key: "normal_month", body: "About 20 jobs, $300 each" });
    await saveAnswer(actor, { key: "next_year", body: "Closed in January. Buying a second truck soon." });
    const now = new Date();
    const next = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 3, 1)).toISOString().slice(0, 7);
    answers = [
      JSON.stringify({ paces: ["closed", ...Array(11).fill("normal")], changes: [{ month: next, kind: "truck", label: "Second truck", qty: 40, said: "Buying a second truck" }], jobsPerMonth: 20, averageJob: 300, missing: ["When you hire"] }),
      JSON.stringify({ summary: "January is closed. You will make $900,000. The second truck helps.", steps: ["Book work for the second truck before it arrives.", "Double sales in under a month."] }),
    ];
    await refreshOutlook(actor);
    const o = (await aiOutlook(actor))!;
    expect(o.outlook!.summary).toBe("January is closed. The second truck helps.");
    expect(o.outlook!.steps).toEqual(["Book work for the second truck before it arrives."]);
    expect(o.outlook!.changes[0].qty).toBe(5);
    if (o.forecast?.status !== "ready") throw new Error("locked");
    expect(o.forecast.fromWords).toBe(true);
    expect(o.forecast.lastYear).toBe(0);
    const open = o.forecast.months.filter((m) => !m.closed && m.key < next);
    for (const m of open) expect(m.expected).toBe(600_000);
    expect(o.forecast.months.find((m) => m.key.endsWith("-01"))!.closed).toBe(true);
    // The forecast everyone else sees hasn't moved.
    const [before] = await systemDb().select({ s: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    expect(before.s.forecastPlan).toBeUndefined();
    await planChange(actor, o.toPlan[0].id);
    expect((await aiOutlook(actor))!.toPlan).toEqual([]);
    const [after] = await systemDb().select({ s: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    expect(after.s.forecastPlan!.changes).toHaveLength(1);
    await expect(planChange(actor, "ai0")).rejects.toThrow(/already/);
  });
});

describe("Ask Squall", () => {
  async function withCustomer() {
    const { actor, agency } = await owner();
    await saveNumber.orThrow(actor, { phone: phone() });
    const c = await createCustomer.orThrow(actor, { firstName: "Dana", lastName: "Reid", phone: "9025550147" } as Parameters<typeof createCustomer.orThrow>[1]);
    await upsertService.orThrow(actor, { name: "House wash", unit: "flat", defaultPrice: "325", defaultDurationMinutes: 90 } as Parameters<typeof upsertService.orThrow>[1]);
    return { actor, agency, c };
  }

  it("looks things up as the person asking, with dollars and local times", async () => {
    const { actor, c } = await withCustomer();
    turns = [call("search_customers", { query: "Dana" }), say("**Dana Reid** is on 902 555 0147.")];
    const items = await ask(actor, "Find Dana");
    expect(items.map((i) => i.text)).toEqual(["Find Dana", "Dana Reid is on 902 555 0147."]);
    const found = chats[1].turns.at(-1)!;
    expect(found.role).toBe("tool");
    expect(found.content).toContain(c.id);
    expect(found.content).toContain('"lifetimeRevenue":"$0.00"');
    expect(found.content).not.toContain("Cents");
    expect(await conversation(actor)).toHaveLength(2);
  });

  it("gives the model tools as plain JSON schemas, only the ones that fit", async () => {
    const { actor, agency } = await owner();
    await ask(actor, "hi");
    await ask(agency, "hi");
    const names = (c: AiChat) => c.tools.map((t) => t.name);
    expect(names(chats[0])).toContain("book_job");
    expect(names(chats[0])).not.toContain("call_queue");
    expect(names(chats[1])).toContain("call_queue");
    expect(names(chats[1])).not.toContain("book_job");
    for (const t of chats.flatMap((c) => c.tools)) expect(t.parameters).toMatchObject({ type: "object" });
  });

  it("texts only after yes, once, with exactly the words on the card", async () => {
    const { actor, c } = await withCustomer();
    turns = [call("text_customer", { customerId: c.id, message: "Hi Dana, we can come Thursday. We're fully insured." }), say("Here's the text to Dana.")];
    const [, reply] = await ask(actor, "Text Dana that we can come Thursday");
    expect(texts).toHaveLength(0);
    expect(reply.card).toMatchObject({ state: "waiting", action: "Send text" });
    expect(reply.card!.lines.find((l) => l.label === "Check")!.value).toContain("fully insured");
    const both = await Promise.allSettled([approve(actor, reply.card!.id), approve(actor, reply.card!.id)]);
    expect(both.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    expect(texts).toEqual([{ to: "+19025550147", body: "Hi Dana, we can come Thursday. We're fully insured." }]);
    expect((await conversation(actor)).at(-1)!.card).toMatchObject({ state: "done", note: "Sent" });
    await expect(approve(actor, reply.card!.id)).rejects.toThrow(/done already/);
  });

  it("books and moves a job on its card's terms", async () => {
    const { actor, c } = await withCustomer();
    const day = new Date(Date.now() + 9 * 86400_000);
    while ([0, 6].includes(day.getUTCDay())) day.setUTCDate(day.getUTCDate() + 1);
    const d = day.toISOString().slice(0, 10);
    turns = [call("book_job", { customerId: c.id, services: [{ name: "Roof wash" }], start: `${d}T10:00` }), call("book_job", { customerId: c.id, services: [{ name: "house wash" }], start: `${d}T10:00` }), say("Check the booking.")];
    const [, reply] = await ask(actor, "Book Dana");
    expect(chats[1].turns.at(-1)!.content).toContain(`"Roof wash" isn't in the price book`);
    expect(await systemDb().select().from(jobs).where(eq(jobs.customerId, c.id))).toHaveLength(0);
    expect(reply.card!.lines.map((l) => l.value).join("\n")).toMatch(/Dana Reid\nHouse wash, \$325.00 before tax\n\w+day, .*10:00 AM, 1 h 30 min/);
    expect(await approve(actor, reply.card!.id)).toMatchObject({ state: "done" });
    const [job] = await systemDb().select().from(jobs).where(eq(jobs.customerId, c.id));
    expect(job.subtotalCents).toBe(32_500);
    turns = [call("move_job", { jobId: job.id, start: `${d}T13:00` }), say("Check the move.")];
    const [, moved] = await ask(actor, "Make it 1");
    expect(await approve(actor, moved.card!.id)).toMatchObject({ state: "done" });
    const [after] = await systemDb().select().from(jobs).where(eq(jobs.id, job.id));
    expect(after.startsAt!.getTime() - job.startsAt!.getTime()).toBe(3 * 3600_000);
    expect(after.endsAt!.getTime() - after.startsAt!.getTime()).toBe(90 * 60_000);
  });

  it("does nothing after no, and says why when it fails", async () => {
    const { actor, c } = await withCustomer();
    turns = [call("text_customer", { customerId: c.id, message: "Hello Dana" }), say("Here.")];
    const [, a] = await ask(actor, "Text Dana hello");
    await decline(actor, a.card!.id);
    await expect(approve(actor, a.card!.id)).rejects.toThrow(/can't be used/);
    turns = [call("text_customer", { customerId: c.id, message: "Hello again" }), say("Here.")];
    const [, b] = await ask(actor, "Text Dana hello");
    await systemDb().update(customers).set({ smsOptIn: false }).where(eq(customers.id, c.id));
    expect(await approve(actor, b.card!.id)).toMatchObject({ state: "failed", note: expect.stringMatching(/opted out/) });
    expect(texts).toHaveLength(0);
    expect(await systemDb().select().from(messages).where(eq(messages.organizationId, actor.organizationId))).toHaveLength(0);
  });

  it("can't reach another business's customer, or another person's cards", async () => {
    const { actor, agency, c } = await withCustomer();
    const theirs = await owner();
    turns = [call("text_customer", { customerId: c.id, message: "Hello" }), call("get_customer", { id: c.id }), say("No.")];
    const [, r] = await ask(theirs.actor, "Text them");
    expect(r.card).toBeUndefined();
    expect(chats[1].turns.at(-1)!.content).toMatch(/not found/i);
    expect(chats[2].turns.at(-1)!.content).toMatch(/not found/i);
    turns = [call("remember", { fact: "Gutters are $4 a foot" }), say("Here.")];
    const [, mine] = await ask(actor, "Remember gutters are $4 a foot");
    for (const a of [theirs.actor, agency]) await expect(approve(a, mine.card!.id)).rejects.toThrow(/not found/i);
    await approve(actor, mine.card!.id);
    expect((await training(actor)).notes).toMatchObject([{ kind: "rule", body: "Gutters are $4 a foot" }]);
  });

  it("refuses an old card, starts over, and saves nothing when the AI fails", async () => {
    const { actor } = await owner();
    turns = [call("create_task", { title: "Call Sam" }), say("Here.")];
    const [, r] = await ask(actor, "Remind me to call Sam");
    await systemDb().update(aiChats).set({ items: (await conversation(actor)).map((i) => ({ ...i, at: "2026-01-01T00:00:00.000Z" })) }).where(and(eq(aiChats.organizationId, actor.organizationId), eq(aiChats.userId, actor.userId!)));
    await expect(approve(actor, r.card!.id)).rejects.toThrow(/day old/);
    await newConversation(actor);
    turns = [say("")];
    await expect(ask(actor, "Hello?")).rejects.toThrow(/no answer/);
    expect(await conversation(actor)).toEqual([]);
  });

  it("stops a model that never stops asking for tools", async () => {
    const { actor } = await owner();
    turns = Array.from({ length: 5 }, () => call("open_tasks", {}));
    await ask(actor, "Loop");
    expect(chats).toHaveLength(6);
    expect(chats.at(-1)!.tools).toEqual([]);
  });
});

describe("Cloudflare", () => {
  const reply = (message: unknown, status = 200) => new Response(JSON.stringify({ choices: [{ message }] }), { status });
  it("asks without thinking, and moves to the other model when the first is full", async () => {
    const { actor } = await owner();
    setAiProviderForTests(null);
    const sent: Record<string, unknown>[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, o: RequestInit) => {
      sent.push(JSON.parse(String(o.body)));
      return sent.length === 1 ? new Response(JSON.stringify({ errors: [{ code: 3040 }] }), { status: 429 }) : reply({ content: "We washed a barn." });
    }));
    expect((await draftSocialPost(actor, "We washed a barn today")).text).toBe("We washed a barn.");
    expect(sent[0].chat_template_kwargs).toEqual({ enable_thinking: false });
    expect(sent[1].model).not.toBe(sent[0].model);
    vi.stubGlobal("fetch", vi.fn(async () => new Response(JSON.stringify({ errors: [{ code: 3036 }] }), { status: 429 })));
    await expect(draftSocialPost(actor, "We washed a barn today")).rejects.toThrow(/allowance is used up/);
  });
  it("passes tool calls and their results through", async () => {
    const { actor } = await owner();
    setAiProviderForTests(null);
    const sent: { messages: { role: string; tool_call_id?: string }[] }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_u: string, o: RequestInit) => {
      sent.push(JSON.parse(String(o.body)));
      return sent.length === 1 ? reply({ content: null, tool_calls: [{ id: "c1", type: "function", function: { name: "open_tasks", arguments: "{}" } }] }) : reply({ content: "You have no tasks." });
    }));
    expect((await ask(actor, "What's on my list?"))[1].text).toBe("You have no tasks.");
    expect(sent[1].messages.at(-1)).toMatchObject({ role: "tool", tool_call_id: "c1" });
  });
});
