import "server-only";
import { z } from "zod";
import { eq, inArray, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { aiMains, organizations } from "@/server/db/schema";
import { loadActor } from "@/server/auth/context";
import { CHAT_KEEP, MAIN_NOTES_MAX, type ChatCard, type ChatItem, type MainNote } from "@/lib/ai-chat";
import { NOTE_MAX } from "@/lib/ai-training";
import { businessKind, type BusinessKind } from "@/lib/industries";
import { formatMoney } from "@/lib/money";
import { shiftIsoDay, todayIso } from "@/lib/dates";
import { aiKey } from "@/server/integrations/ai";
import { can, type Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { revenuePanel } from "../dashboard";
import { listMyBusinesses } from "../organizations";
import { businessBrief } from "./brief";
import { assertPersonalAi, openLine } from "./call";
import { carryOut, manners, offer, question, runIn, schemaOf, talk, turnDown, type Offer, type Store } from "./talk";
import { calling, readable, toolsFor, type Tool } from "./tools";
import { trainingProgress } from "./training";

/**
 * An account's main AI. It covers every business the person owns: it looks things up in them, sums them up, prepares
 * changes in them and teaches each one's own AI. Businesses where they only work for somebody else belong to another
 * account and stay out of it.
 *
 * It has no access of its own. Every tool runs as this person in the one business it was asked about, through the same
 * code as that business's own AI, so their role and the database's walls between businesses count here too.
 */

const ROUNDS = 8;
const ALL = "all of them";

export type Owned = { id: string; name: string; kind: BusinessKind; demo: boolean; actor: Actor };

/** The businesses of this account, with the person as an actor in each. */
export async function ownedBusinesses(me: Actor): Promise<Owned[]> {
  if (me.type !== "user" || !me.userId) return [];
  const list = (await listMyBusinesses(me.userId)).filter((b) => b.roleKey === "owner");
  if (!list.length) return [];
  const demos = new Set((await systemDb().select({ id: organizations.id }).from(organizations).where(sql`${inArray(organizations.id, list.map((b) => b.id))} and ${organizations.settings}->>'demo' = 'true'`)).map((o) => o.id));
  const used = new Set<string>();
  const out: Owned[] = [];
  for (const b of list) {
    const actor = await loadActor(me.userId, b.id);
    // It gives another business back when this one can't be opened any more.
    if (actor?.organizationId !== b.id || actor.roleKey !== "owner") continue;
    let name = b.name;
    for (let n = 2; used.has(name.toLowerCase()) || name.toLowerCase() === ALL; n++) name = `${b.name} (${n})`;
    used.add(name.toLowerCase());
    out.push({ id: b.id, name, kind: businessKind(b.industries), demo: demos.has(b.id), actor: { ...actor, userName: me.userName, userEmail: me.userEmail } });
  }
  return out;
}

async function open(me: Actor): Promise<Owned[]> {
  await assertPersonalAi(me);
  const all = await ownedBusinesses(me);
  if (!all.length) throw precondition("The main AI is for people who own a business in Squall.");
  return all;
}

export const mainAiReady = async (me: Actor) => {
  try {
    return (await open(me)).length > 0;
  } catch {
    return false;
  }
};

/** Changes this person's own row and nobody else's. */
const changeRow = <T>(userId: string, fn: (row: { items: ChatItem[]; notes: MainNote[] }) => { items?: ChatItem[]; notes?: MainNote[]; out: T }) =>
  systemDb().transaction(async (tx) => {
    await tx.insert(aiMains).values({ userId }).onConflictDoNothing();
    const [row] = await tx.select({ items: aiMains.items, notes: aiMains.notes }).from(aiMains).where(eq(aiMains.userId, userId)).for("update");
    const { out, items, notes } = fn(row);
    if (items || notes) await tx.update(aiMains).set({ ...(items ? { items: items.slice(-CHAT_KEEP) } : {}), ...(notes ? { notes } : {}) }).where(eq(aiMains.userId, userId));
    return out;
  });
const store =
  (me: Actor): Store =>
  (fn) =>
    changeRow(me.userId!, (row) => fn(row.items));
const row = async (me: Actor) => (await systemDb().select({ items: aiMains.items, notes: aiMains.notes }).from(aiMains).where(eq(aiMains.userId, me.userId!)))[0] ?? { items: [], notes: [] };

export async function mainConversation(me: Actor): Promise<ChatItem[]> {
  await open(me);
  return (await row(me)).items;
}
export async function newMainConversation(me: Actor) {
  await open(me);
  await store(me)(() => ({ items: [], out: null }));
}

export type MainOverview = { businesses: { id: string; name: string; kind: BusinessKind; demo: boolean; done: number; of: number; notes: number }[]; notes: MainNote[] };

/** The main AI's page: what each business's AI has learned, and what this one keeps in mind. */
export async function mainOverview(me: Actor): Promise<MainOverview> {
  const mine = await open(me);
  const [taught, { notes }] = await Promise.all([Promise.all(mine.map((b) => trainingProgress(b.actor))), row(me)]);
  return { businesses: mine.map((b, i) => ({ id: b.id, name: b.name, kind: b.kind, demo: b.demo, ...taught[i] })), notes };
}

export async function saveMainNote(me: Actor, raw: string) {
  await open(me);
  const body = raw.trim();
  if (body.length < 2) throw invalid("Write a few words.");
  if (body.length > NOTE_MAX) throw invalid(`Keep it under ${NOTE_MAX} characters.`);
  await changeRow(me.userId!, ({ notes }) => {
    if (notes.some((n) => n.body.toLowerCase() === body.toLowerCase())) return { out: null };
    if (notes.length >= MAIN_NOTES_MAX) throw precondition(`The main AI keeps up to ${MAIN_NOTES_MAX} things in mind. Delete some first.`);
    return { notes: [...notes, { id: crypto.randomUUID(), body, at: new Date().toISOString() }], out: null };
  });
}
export async function deleteMainNote(me: Actor, id: string) {
  await open(me);
  await changeRow(me.userId!, ({ notes }) => {
    if (!notes.some((n) => n.id === id)) throw notFound("Note");
    return { notes: notes.filter((n) => n.id !== id), out: null };
  });
}

// ---- What it can use ----

/** This month and last month in every business. The adding up is done here, never by the AI. */
async function allNumbers(mine: Owned[]) {
  const totals = new Map<string, { thisMonth: number; lastMonth: number }>();
  const each = await Promise.all(
    mine.map(async (b) => {
      const a = b.actor;
      const has = a.industries ?? [];
      const out: Record<string, unknown> = { ...(b.demo ? { note: "A demo with made-up numbers, not in the total" } : {}) };
      let [now, before] = [0, 0];
      if (b.kind === "exterior_cleaning" && can(a, "dashboard.financials")) {
        const [m, l] = await Promise.all([revenuePanel(a, "month"), revenuePanel(a, "month", 1)]);
        const pick = (p: typeof m) => p && { revenueCents: p.totals.revenue, collectedCents: p.totals.collected, expensesCents: p.totals.expenses, profitCents: p.totals.profit, jobsFinished: p.totals.jobs };
        Object.assign(out, { thisMonth: pick(m), lastMonth: pick(l) });
        now += m?.totals.revenue ?? 0;
        before += l?.totals.revenue ?? 0;
      }
      if (has.includes("vending")) {
        const { vendingProfit } = await import("../vending/money");
        const today = todayIso(a.timezone);
        const first = `${today.slice(0, 7)}-01`;
        const end = shiftIsoDay(first, -1);
        const [m, l] = await Promise.all([vendingProfit(a, first, today), vendingProfit(a, `${end.slice(0, 7)}-01`, end)]);
        const pick = (p: typeof m) => ({ salesCents: p.totals.salesCents, profitCents: p.totals.profitCents });
        Object.assign(out, { machinesThisMonth: pick(m), machinesLastMonth: pick(l) });
        now += m.totals.salesCents;
        before += l.totals.salesCents;
      }
      if (has.includes("agency")) out.sales = await calling.run(a, {} as never);
      if (!b.demo) {
        const t = totals.get(a.currency) ?? { thisMonth: 0, lastMonth: 0 };
        totals.set(a.currency, { thisMonth: t.thisMonth + now, lastMonth: t.lastMonth + before });
      }
      return `${b.name}: ${readable(out, a).slice(0, 1800)}`;
    }),
  );
  const sum = [...totals].map(([cur, t]) => `${formatMoney(t.thisMonth, cur)} ${cur} this month, ${formatMoney(t.lastMonth, cur)} ${cur} last month`).join("; ");
  return `${each.join("\n")}\nTotal revenue of all businesses, finished jobs and machine sales, already added up: ${sum}. Money agency clients pay every month isn't in it.`;
}

function offersFor(me: Actor, mine: Owned[]): Offer[] {
  const find = (name: unknown) => {
    const want = String(name ?? "").trim().toLowerCase();
    return mine.find((b) => b.name.toLowerCase() === want);
  };
  const names = (list: Owned[]) => list.map((b) => b.name);
  const which = (list: Owned[]) => `Say which business: ${names(list).join(", ")}.`;
  /** Businesses whose rules it has read, so it doesn't write to a customer without them. */
  const briefs = new Map<string, string>();
  const know = async (b: Owned) => {
    const had = briefs.get(b.id);
    if (had !== undefined) return had;
    const { text } = await businessBrief(b.actor, { inside: true });
    briefs.set(b.id, text);
    return text;
  };

  // The same tools the businesses' own AIs have, each with the business it's for.
  const byName = new Map<string, { t: Tool; at: { b: Owned; t: Tool }[] }>();
  for (const b of mine)
    for (const t of toolsFor(b.actor)) {
      const e = byName.get(t.name) ?? { t, at: [] };
      e.at.push({ b, t });
      byName.set(t.name, e);
    }
  const shared = [...byName.values()].map(({ t, at }): Offer => {
    const base = schemaOf(t.schema) as { properties?: Record<string, unknown>; required?: string[] };
    const list = at.map((x) => x.b);
    // Looking the same thing up everywhere is one step instead of one for each business.
    const every = t.kind === "read" && list.length > 1;
    const own = offer(t, me);
    return {
      name: t.name,
      description: t.name === "remember" ? "Teach one business's own AI a price, a rule or a fact about that business. Shows a card to approve." : own.description,
      parameters: { ...base, type: "object", properties: { business: { type: "string", enum: [...names(list), ...(every ? [ALL] : [])], description: "Which business" }, ...base.properties }, required: ["business", ...(base.required ?? [])] },
      use: async (raw) => {
        const { business, ...args } = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
        if (every && String(business).trim().toLowerCase() === ALL) {
          const said = await Promise.all(
            at.map(async (x) => {
              const r = await offer(x.t, x.b.actor).use(args).catch((e) => `That didn't work: ${e instanceof Error ? e.message : ""}`);
              return `${x.b.name}: ${String(r).slice(0, Math.floor(9000 / at.length))}`;
            }),
          );
          return said.join("\n");
        }
        const b = find(business);
        const x = b && at.find((y) => y.b.id === b.id);
        if (!x) return b ? `${b.name} doesn't have that. ${which(list)}` : which(list);
        if (x.t.kind === "change" && x.t.words && !briefs.has(x.b.id)) return `Nothing is shown yet. Read what ${x.b.name} wants first, then call this again with a message that keeps to it:\n${await know(x.b)}`;
        const r = await offer(x.t, x.b.actor).use(args);
        if (typeof r === "string") return r;
        return { ...r, known: r.words ? await know(x.b) : undefined, card: { ...r.card, lines: [{ label: "Business", value: x.b.name }, ...r.card.lines], business: { id: x.b.id, name: x.b.name } } };
      },
    };
  });

  const one = z.object({ business: z.string().describe("Which business") });
  const fact = z.object({ fact: z.string().trim().min(2).max(NOTE_MAX).describe("One plain sentence, in the user's own terms") });
  return [
    { name: "all_businesses", description: "This month and last month in every business side by side, with the total. Use it for any question about how things are going overall.", parameters: schemaOf(z.object({})), use: () => allNumbers(mine) },
    {
      name: "what_it_knows",
      description: "Everything one business's own AI was taught: its services, prices, rules and the owner's plans.",
      parameters: { ...schemaOf(one), properties: { business: { type: "string", enum: names(mine) } } },
      use: async (raw) => {
        const b = find((raw as { business?: unknown } | null)?.business);
        return b ? know(b) : which(mine);
      },
    },
    ...shared,
    {
      name: "remember_overall",
      description: "Remember something about the user or about all their businesses together, for you alone. For a fact about one business use remember instead. Shows a card to approve.",
      parameters: schemaOf(fact),
      use: async (raw) => {
        const a = fact.safeParse(raw ?? {});
        if (!a.success) return "Say what to remember, in one sentence.";
        return { card: { tool: "remember_overall", args: a.data, title: "Remember this", action: "Remember", lines: [{ label: "For", value: "Your main AI, all businesses" }, { label: "Note", value: a.data.fact }] } };
      },
    },
  ];
}

const KIND: Record<BusinessKind, string> = { exterior_cleaning: "service business", vending: "vending machines", agency: "sells to other businesses by calling them" };

export async function askMain(me: Actor, raw: string): Promise<ChatItem[]> {
  const mine = await open(me);
  const text = question(raw);
  // It reads things from all of their businesses, so it only runs on a key of this account or the one it was given.
  let lead = mine.find((b) => b.id === me.organizationId) ?? mine[0];
  for (const b of mine)
    if (await aiKey(b.id)) {
      lead = b;
      break;
    }
  const line = await openLine(lead.actor, { main: true });
  const [{ items, notes }, taught] = await Promise.all([row(me), Promise.all(mine.map((b) => trainingProgress(b.actor)))]);
  const now = mine.find((b) => b.id === me.organizationId);
  return talk({
    line,
    store: store(me),
    past: items,
    system: `You are the main assistant inside Squall for ${me.userName}, who owns ${mine.length === 1 ? "one business" : `${mine.length} businesses`}. You can look things up and prepare changes in each of them, compare them, and teach each business's own AI. Each business keeps its own customers, prices and rules: never use what belongs to one in another.
Always say which business something is about. If it isn't clear which one ${me.userName} means for a change, ask.
${manners(lead.actor)}`,
    facts: [
      `The businesses:\n${mine.map((b, i) => `- ${b.name}: ${KIND[b.kind]}${b.demo ? ", a demo with made-up data" : ""}. Its AI has ${taught[i].done} of ${taught[i].of} training questions answered`).join("\n")}`,
      now && `${me.userName} has ${now.name} open right now.`,
      notes.length && `What ${me.userName} asked you to remember:\n${notes.map((n) => `- ${n.body.replace(/\s*\n\s*/g, " / ")}`).join("\n")}`,
    ]
      .filter(Boolean)
      .join("\n\n"),
    tools: offersFor(me, mine),
    text,
    rounds: ROUNDS,
  });
}

export async function approveMain(me: Actor, cardId: string): Promise<ChatCard> {
  await open(me);
  return carryOut(store(me), cardId, async (card) => {
    if (card.tool === "remember_overall") {
      await saveMainNote(me, String(card.args.fact ?? ""));
      return { note: "Saved for your main AI", href: "/settings/main-ai" };
    }
    // Looked up again now: the business may have been sold or left since the card was made.
    const b = (await ownedBusinesses(me)).find((x) => x.id === card.business?.id);
    if (!b) throw precondition("You don't own that business any more.");
    return runIn(b.actor)(card);
  });
}

export async function declineMain(me: Actor, cardId: string) {
  await open(me);
  await turnDown(store(me), cardId);
}
