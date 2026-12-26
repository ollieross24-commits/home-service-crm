import "server-only";
import { and, eq } from "drizzle-orm";
import { aiChats } from "@/server/db/schema";
import { CHAT_KEEP, type ChatCard, type ChatItem } from "@/lib/ai-chat";
import { query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { businessBrief } from "./brief";
import { assertPersonalAi, openLine } from "./call";
import { carryOut, manners, offer, question, runIn, talk, turnDown, type Store } from "./talk";
import { toolsFor } from "./tools";

/**
 * The AI of one business. It answers from that business's own records and what it was taught, and prepares changes there
 * as cards. It has no way to look at another business. Conversations belong to one person in one business.
 */

const ROUNDS = 6;

const mine = (actor: Actor) => and(eq(aiChats.organizationId, actor.organizationId), eq(aiChats.userId, actor.userId!));

const store =
  (actor: Actor): Store =>
  (fn) =>
    query(actor, null, async (tx) => {
      await tx.insert(aiChats).values({ organizationId: actor.organizationId, userId: actor.userId! }).onConflictDoNothing();
      const [row] = await tx.select({ items: aiChats.items }).from(aiChats).where(mine(actor)).for("update");
      const r = fn(row.items);
      await tx.update(aiChats).set({ items: r.items.slice(-CHAT_KEEP) }).where(mine(actor));
      return r.out;
    });

export async function conversation(actor: Actor): Promise<ChatItem[]> {
  await assertPersonalAi(actor);
  return query(actor, null, async (tx) => (await tx.select({ items: aiChats.items }).from(aiChats).where(mine(actor)))[0]?.items ?? []);
}

export async function newConversation(actor: Actor) {
  await assertPersonalAi(actor);
  await store(actor)(() => ({ items: [], out: null }));
}

export async function ask(actor: Actor, raw: string): Promise<ChatItem[]> {
  await assertPersonalAi(actor);
  const text = question(raw);
  const line = await openLine(actor);
  const [past, brief] = [await conversation(actor), await businessBrief(actor, { inside: true })];
  return talk({
    line,
    store: store(actor),
    past,
    system: `You are the assistant inside Squall, the software ${actor.organizationName} runs on. You are talking to ${actor.userName}. You only know ${actor.organizationName}, no other business.
${manners(actor)}`,
    facts: brief.text,
    tools: toolsFor(actor).map((t) => offer(t, actor)),
    text,
    rounds: ROUNDS,
  });
}

export async function approve(actor: Actor, cardId: string): Promise<ChatCard> {
  await assertPersonalAi(actor);
  return carryOut(store(actor), cardId, runIn(actor));
}

export async function decline(actor: Actor, cardId: string) {
  await assertPersonalAi(actor);
  await turnDown(store(actor), cardId);
}
