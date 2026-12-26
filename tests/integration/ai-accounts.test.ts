import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb, withTenant } from "@/server/db/client";
import { aiMains, customers, memberships, organizations, platformAudit, platformStaff, user } from "@/server/db/schema";
import { personalAiReady } from "@/server/domain/ai";
import { SHARED_A_DAY } from "@/server/domain/ai/call";
import { approve, ask, conversation } from "@/server/domain/ai/assistant";
import { businessBrief } from "@/server/domain/ai/brief";
import { approveMain, askMain, declineMain, deleteMainNote, mainAiReady, mainConversation, mainOverview, newMainConversation, ownedBusinesses, saveMainNote } from "@/server/domain/ai/main";
import { aiOutlook } from "@/server/domain/ai/outlook";
import { saveAnswer, saveNote, training } from "@/server/domain/ai/training";
import { createCustomer } from "@/server/domain/customers";
import { setupOrganization } from "@/server/domain/organizations";
import { giveAiByEmail, giveAiTo, listAiAccess, takeAiFrom } from "@/server/domain/platform/admin";
import type { Actor } from "@/server/domain/_core/actor";
import { connectAi, connectPersonalAi, disconnectPersonalAi, setAiProviderForTests, type AiCall, type AiChat, type AiSecret } from "@/server/integrations/ai";
import { actorFor, addMember, createOrgWithOwner, createUser } from "../support/factories";
import { createAgency } from "../support/agency";

const KEY = { accountId: "a".repeat(32), token: "tok_" + "x".repeat(36) };
const OTHER_KEY = { accountId: "b".repeat(32), token: "tok_" + "y".repeat(36) };
let chats: AiChat[] = [];
let keys: AiSecret[] = [];
let turns: { text: string; calls: AiCall[] }[] = [];
const call = (name: string, args: unknown): { text: string; calls: AiCall[] } => ({ text: "", calls: [{ id: crypto.randomUUID(), name, args }] });
const say = (text: string) => ({ text, calls: [] });
/** Everything the AI was told in the last round. */
const told = () => JSON.stringify(chats.at(-1)!.turns);

beforeEach(() => {
  chats = [];
  keys = [];
  turns = [];
  setAiProviderForTests({
    complete: async () => "Thanks for asking.",
    chat: async (k, c) => (keys.push(k), chats.push(structuredClone(c)), turns.shift() ?? say("Done looking.")),
  });
});
afterEach(() => setAiProviderForTests(null));

const service = async (userId: string, name: string) => actorFor(userId, (await setupOrganization(userId, { name, province: "PE", timezone: "America/Halifax", industries: ["exterior_cleaning"] }, { additional: true })).organizationId);

/** The Squall owner with a key, an agency and two service businesses. */
async function ollie() {
  const me = await createAgency("Head office");
  await connectPersonalAi(me.owner.id, KEY);
  return { agency: me.actor, clear: await service(me.owner.id, "Clear View"), snow: await service(me.owner.id, "Salty") };
}
/** Somebody else, with a business of their own. */
async function other(name = "Bob's Gutters") {
  const o = await createOrgWithOwner(name);
  return o.actor;
}
const EVERYTHING = (a: Actor) => [() => ask(a, "hi"), () => conversation(a), () => training(a), () => approve(a, "x"), () => askMain(a, "hi"), () => mainConversation(a), () => mainOverview(a), () => approveMain(a, "x"), () => declineMain(a, "x"), () => saveMainNote(a, "hello"), () => deleteMainNote(a, "x"), () => newMainConversation(a)];

describe("who has the AI", () => {
  it("is nobody but the owner until they give it, and nobody again after they take it away", async () => {
    const me = await ollie();
    const bob = await other();
    const { actor: mate } = await addMember(bob, "admin", "Terry");
    expect(await mainAiReady(me.clear)).toBe(true);
    for (const a of [bob, mate]) for (const f of EVERYTHING(a)) await expect(f()).rejects.toThrow(/isn't switched on/);

    await giveAiTo(me.clear, bob.userId!);
    expect(await personalAiReady(bob)).toBe(true);
    expect((await ask(bob, "hi")).at(-1)!.text).toBe("Done looking.");
    await saveNote(bob, { body: "Gutters are $9 a foot" });
    await saveMainNote(bob, "Bob is off on Fridays");
    // It's for Bob, not for everyone who works there.
    for (const f of EVERYTHING(mate)) await expect(f()).rejects.toThrow(/isn't switched on/);

    turns = [call("remember", { fact: "Never on Sundays" }), say("Shown.")];
    const card = (await ask(bob, "Remember never on Sundays")).at(-1)!.card!;
    await takeAiFrom(me.clear, bob.userId!);
    for (const f of [...EVERYTHING(bob), () => approve(bob, card.id)]) await expect(f()).rejects.toThrow(/isn't switched on/);
    expect(await aiOutlook(bob)).toBeNull();
    expect(await mainAiReady(bob)).toBe(false);
    // The owner's own is as it was, and Bob's comes back as they left it.
    expect(await personalAiReady(me.clear)).toBe(true);
    await giveAiTo(me.clear, bob.userId!);
    expect((await mainOverview(bob)).notes.map((n) => n.body)).toEqual(["Bob is off on Fridays"]);
  });

  it("is only the Squall owner's to give, and every change is written down", async () => {
    const me = await ollie();
    const bob = await other();
    const admin = await createUser("Admin Andy");
    await systemDb().insert(platformStaff).values({ userId: admin.id, role: "admin" });
    for (const who of [bob, { userId: admin.id }, { userId: null }]) {
      await expect(giveAiTo(who, bob.userId!)).rejects.toThrow(/staff/i);
      await expect(giveAiByEmail(who, "a@b.ca")).rejects.toThrow(/staff/i);
      await expect(takeAiFrom(who, bob.userId!)).rejects.toThrow(/staff/i);
      await expect(listAiAccess(who)).rejects.toThrow(/staff/i);
    }
    const [{ email }] = await systemDb().select({ email: user.email }).from(user).where(eq(user.id, bob.userId!));
    await giveAiByEmail(me.agency, ` ${email.toUpperCase()} `);
    await expect(giveAiByEmail(me.agency, email)).rejects.toThrow(/already/);
    await expect(giveAiByEmail(me.agency, "nobody@nowhere.test")).rejects.toThrow(/sign up first/);
    expect((await listAiAccess(me.agency)).find((p) => p.userId === bob.userId)).toMatchObject({ email, businesses: "Bob's Gutters" });
    await takeAiFrom(me.agency, bob.userId!);
    await takeAiFrom(me.agency, bob.userId!);
    const log = await systemDb().select({ action: platformAudit.action, by: platformAudit.actorUserId }).from(platformAudit).where(eq(platformAudit.targetId, bob.userId!));
    expect(log).toEqual([{ action: "ai.give", by: me.agency.userId }, { action: "ai.take", by: me.agency.userId }]);
    await systemDb().update(user).set({ bannedAt: new Date() }).where(eq(user.id, bob.userId!));
    await expect(giveAiTo(me.agency, bob.userId!)).rejects.toThrow(/banned/);
  });

  it("runs on the owner's key with a daily limit, or on the business's own without one", async () => {
    await systemDb().delete(platformStaff);
    const me = await ollie();
    const bob = await other();
    await giveAiTo(me.clear, bob.userId!);
    // The limit by the minute is a different one, so the questions are spread over the two AIs here.
    for (let i = 0; i < SHARED_A_DAY; i++) await (i % 2 ? askMain(bob, "hi") : ask(bob, "hi"));
    expect(keys.every((k) => k.accountId === KEY.accountId)).toBe(true);
    await expect(ask(bob, "hi")).rejects.toThrow(/for today/);
    await expect(askMain(bob, "hi")).rejects.toThrow(/for today/);
    await connectAi(bob.organizationId, bob.userId, OTHER_KEY);
    await systemDb().execute("delete from rate_limit where key like 'ai:%' or key like 'ai-main:%'");
    keys = [];
    await ask(bob, "hi");
    await askMain(bob, "hi");
    expect(keys.map((k) => k.accountId)).toEqual([OTHER_KEY.accountId, OTHER_KEY.accountId]);
    // The owner's key going away stops the people who lean on it.
    const cara = await other("Cara Cleans");
    await giveAiTo(me.clear, cara.userId!);
    await disconnectPersonalAi(me.clear.userId!);
    expect(await personalAiReady(cara)).toBe(false);
    expect(await personalAiReady(bob)).toBe(true);
  });
});

describe("one account knows nothing of another", () => {
  it("keeps chats, notes, training and records apart, also when somebody works in the other's business", async () => {
    const me = await ollie();
    const bob = await other();
    await giveAiTo(me.clear, bob.userId!);
    await createCustomer(me.clear, { firstName: "Dana", lastName: "Secret", type: "residential" } as Parameters<typeof createCustomer>[1]);
    await saveAnswer(me.clear, { key: "next_year", body: "Buying a second van in May" });
    await saveMainNote(me.clear, "The van money is in the other account");
    await askMain(me.clear, "Tell me about the van");

    // Bob also cleans windows for Clear View now and then.
    const [role] = await systemDb().execute<{ id: string }>(`select id from roles where organization_id = '${me.clear.organizationId}' and key = 'technician'`);
    await systemDb().insert(memberships).values({ organizationId: me.clear.organizationId, userId: bob.userId!, roleId: role.id, status: "active" });

    expect((await ownedBusinesses(bob)).map((b) => b.name)).toEqual(["Bob's Gutters"]);
    expect(await mainConversation(bob)).toEqual([]);
    const tries = ["Clear View", "Salty", "all of them", me.clear.organizationId];
    turns = [{ text: "", calls: tries.map((business) => ({ id: business, name: "search_customers", args: { business, query: "Dana" } })) }, { text: "", calls: tries.map((business) => ({ id: business, name: "what_it_knows", args: { business } })) }, call("all_businesses", {}), say("Nothing.")];
    await askMain(bob, "Who is Dana at Clear View?");
    for (const secret of ["Dana Secret", '"Secret', "second van", "van money", "Salty:"]) expect(told()).not.toContain(secret);
    // At work in Clear View the AI there does what a technician may do: no owner's plans and no teaching.
    const atWork = await actorFor(bob.userId!, me.clear.organizationId);
    expect((await businessBrief(atWork, { inside: true })).text).not.toContain("second van");
    await ask(atWork, "What's planned?");
    expect(told()).not.toContain("second van");
    expect(chats.at(-1)!.tools.map((t) => t.name)).not.toContain("remember");
    expect(await conversation(atWork)).toHaveLength(2);
    expect(JSON.stringify(await conversation(me.clear))).not.toContain("planned");
  });

  it("keeps the main AI's table away from the app's own database login", async () => {
    const me = await ollie();
    await saveMainNote(me.clear, "Mine alone");
    await expect(withTenant({ organizationId: me.clear.organizationId, userId: me.clear.userId }, (tx) => tx.select().from(aiMains))).rejects.toThrow();
  });

  it("can't use another account's card", async () => {
    const me = await ollie();
    const bob = await other();
    await giveAiTo(me.clear, bob.userId!);
    turns = [call("remember", { business: "Clear View", fact: "Closed on Sundays" }), say("Shown.")];
    const card = (await askMain(me.clear, "Closed on Sundays from now on")).at(-1)!.card!;
    await expect(approveMain(bob, card.id)).rejects.toThrow(/not found/i);
    await expect(approve(me.clear, card.id)).rejects.toThrow(/not found/i);
    expect((await training(me.clear)).notes).toHaveLength(0);
  });
});

describe("the AI of one business", () => {
  it("has no way into the account's other businesses", async () => {
    const me = await ollie();
    await createCustomer(me.snow, { firstName: "Sam", lastName: "Salted", type: "residential" } as Parameters<typeof createCustomer>[1]);
    await saveNote(me.snow, { body: "Driveways are $45" });
    turns = [call("search_customers", { query: "Sam", business: "Salty" }), call("all_businesses", {}), say("Nobody.")];
    await ask(me.clear, "Who is Sam?");
    expect(told()).not.toContain("Salted");
    expect(told()).not.toContain("$45");
    expect(told()).toContain("There is no such tool.");
  });

  it("asks its training questions and learns the answer once approved", async () => {
    const me = await ollie();
    turns = [call("training_questions", {}), call("answer_training_question", { key: "area", answer: "All of PEI" }), say("Shown.")];
    const card = (await ask(me.clear, "We work in all of PEI")).at(-1)!.card!;
    expect((await training(me.clear)).notes).toHaveLength(0);
    expect(await approve(me.clear, card.id)).toMatchObject({ state: "done" });
    expect((await training(me.clear)).notes.map((n) => [n.key, n.body])).toEqual([["area", "All of PEI"]]);
  });
});

describe("the main AI", () => {
  it("looks things up in one business or all, and adds them up itself", async () => {
    const me = await ollie();
    await createCustomer(me.clear, { firstName: "Dana", lastName: "Reid", type: "residential" } as Parameters<typeof createCustomer>[1]);
    await createCustomer(me.snow, { firstName: "Dana", lastName: "Frost", type: "residential" } as Parameters<typeof createCustomer>[1]);
    const add = (org: string, cents: number) => systemDb().execute(`insert into jobs (organization_id, number, customer_id, status, subtotal_cents, total_cents, starts_at, ends_at, completed_at, confirmation_token) select '${org}', 9001, id, 'completed', ${cents}, ${cents}, now(), now() + interval '1 hour', now(), gen_random_uuid() from customers where organization_id = '${org}' limit 1`);
    await add(me.clear.organizationId, 40_000);
    await add(me.snow.organizationId, 25_000);
    turns = [call("search_customers", { business: "Salty", query: "Dana" }), say("One.")];
    await askMain(me.agency, "Dana at Salty?");
    expect(told()).toContain("Dana Frost");
    expect(told()).not.toContain("Dana Reid");
    turns = [call("search_customers", { business: "all of them", query: "Dana" }), call("all_businesses", {}), say("Both.")];
    await askMain(me.agency, "Every Dana, and how is the month?");
    expect(told()).toContain("Dana Frost");
    expect(told()).toContain("Dana Reid");
    expect(told()).toContain("$650.00 CAD this month");
    // Demo numbers never count.
    await systemDb().update(organizations).set({ settings: { demo: true } }).where(eq(organizations.id, me.snow.organizationId));
    turns = [call("all_businesses", {}), say("Ok.")];
    await askMain(me.agency, "And now?");
    expect(told()).toContain("$400.00 CAD this month");
  });

  it("makes a change in the business on the card, after approval only", async () => {
    const me = await ollie();
    turns = [call("add_customer", { business: "Salty", firstName: "Nora", lastName: "New" }), say("Have a look.")];
    const card = (await askMain(me.agency, "Add Nora New to Salty")).at(-1)!.card!;
    expect(card.lines[0]).toEqual({ label: "Business", value: "Salty" });
    const nora = () => systemDb().select({ org: customers.organizationId }).from(customers).where(eq(customers.lastName, "New"));
    const before = (await nora()).length;
    expect(await approveMain(me.agency, card.id)).toMatchObject({ state: "done" });
    const after = await nora();
    expect(after).toHaveLength(before + 1);
    expect(after.at(-1)!.org).toBe(me.snow.organizationId);
    await expect(approveMain(me.agency, card.id)).rejects.toThrow(/done already/);

    // Which one? It has to say.
    turns = [call("add_customer", { firstName: "No", lastName: "Where" }), say("Which one?")];
    expect((await askMain(me.agency, "Add No Where")).at(-1)!.card).toBeUndefined();
    expect(told()).toContain("Say which business");
    // Not in a business they gave up since.
    turns = [call("add_customer", { business: "Salty", firstName: "Too", lastName: "Late" }), say("Have a look.")];
    const late = (await askMain(me.agency, "Add Too Late")).at(-1)!.card!;
    await systemDb().update(memberships).set({ status: "deactivated" }).where(eq(memberships.organizationId, me.snow.organizationId));
    expect(await approveMain(me.agency, late.id)).toMatchObject({ state: "failed", note: "You don't own that business any more." });
  });

  it("teaches one business's AI, and only that one", async () => {
    const me = await ollie();
    turns = [call("remember", { business: "Clear View", fact: "Gutters are $4 a foot" }), say("Shown.")];
    await approveMain(me.agency, (await askMain(me.agency, "Clear View charges $4 a foot")).at(-1)!.card!.id);
    turns = [call("answer_training_question", { business: "Salty", key: "area", answer: "Stratford" }), say("Shown.")];
    await approveMain(me.agency, (await askMain(me.agency, "Salty only does Stratford")).at(-1)!.card!.id);
    expect((await training(me.clear)).notes.map((n) => n.body)).toEqual(["Gutters are $4 a foot"]);
    expect((await training(me.snow)).notes.map((n) => n.body)).toEqual(["Stratford"]);
    expect((await training(me.agency)).notes).toHaveLength(0);
    const o = await mainOverview(me.agency);
    expect(o.businesses.map((b) => [b.name, b.done, b.notes])).toEqual([["Head office", 0, 0], ["Clear View", 0, 1], ["Salty", 1, 1]]);
  });

  it("reads a business's rules before it writes to one of its customers", async () => {
    const me = await ollie();
    await saveNote(me.clear, { body: "Always sign off with The Clear View crew" });
    const c = await createCustomer(me.clear, { firstName: "Dana", lastName: "Reid", phone: "9025550147", smsOptIn: true, type: "residential" } as Parameters<typeof createCustomer>[1]);
    const id = c.ok ? c.data.id : "";
    const text = call("text_customer", { business: "Clear View", customerId: id, message: "Hi Dana, we can come Thursday." });
    turns = [text, structuredClone(text), say("Have a look.")];
    const items = await askMain(me.agency, "Text Dana that we can come Thursday");
    expect(told()).toContain("Always sign off with The Clear View crew");
    expect(items.flatMap((i) => i.card ?? [])).toHaveLength(1);
  });

  it("remembers things about the account for itself", async () => {
    const me = await ollie();
    turns = [call("remember_overall", { fact: "Books are done on Fridays" }), say("Shown.")];
    await approveMain(me.agency, (await askMain(me.agency, "I do the books on Fridays")).at(-1)!.card!.id);
    await askMain(me.snow, "When are the books?");
    expect(told()).toContain("Books are done on Fridays");
    await ask(me.snow, "When are the books?");
    expect(told()).not.toContain("Books are done on Fridays");
    await deleteMainNote(me.agency, (await mainOverview(me.agency)).notes[0].id);
    expect((await mainOverview(me.agency)).notes).toEqual([]);
  });
});
