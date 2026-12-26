import "server-only";
import type { z } from "zod";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { aiAccess, platformStaff } from "@/server/db/schema";
import { AiError, aiKey, aiProvider, personalAiKey, type AiAsk, type AiChat, type AiSecret } from "@/server/integrations/ai";
import { rateLimit } from "@/server/security/rate-limit";
import { jsonIn } from "@/lib/ai-training";
import type { Actor } from "../_core/actor";
import { precondition } from "../_core/errors";
import { isPlatformOwner } from "../platform";

/** Questions a day for somebody who uses the Squall owner's key, so one account can't use up everybody's free allowance. */
export const SHARED_A_DAY = 30;

type Pass = { key: AiSecret; /** It runs on the Squall owner's key, not on one of their own. */ shared: boolean };

/** The key of a Squall owner, for the people they gave the AI to. */
async function ownersKey(grantedBy: string | null) {
  const owners = await systemDb().select({ id: platformStaff.userId }).from(platformStaff).where(eq(platformStaff.role, "owner")).orderBy(platformStaff.createdAt);
  for (const o of owners.sort((a, b) => Number(b.id === grantedBy) - Number(a.id === grantedBy))) {
    const key = await personalAiKey(o.id);
    if (key) return key;
  }
  return null;
}

/**
 * Who gets everything the AI does: a Squall owner with their own key, and the people an owner gave it to in the admin
 * console. The second group runs on the key of the business they have open, or on the owner's when it has none.
 */
async function personal(actor: Actor): Promise<Pass | null> {
  if (actor.type !== "user" || !actor.userId) return null;
  if (await isPlatformOwner(actor)) {
    const key = await personalAiKey(actor.userId);
    if (key) return { key, shared: false };
  }
  const [given] = await systemDb().select({ by: aiAccess.grantedBy }).from(aiAccess).where(eq(aiAccess.userId, actor.userId));
  if (!given) return null;
  const own = await aiKey(actor.organizationId);
  if (own) return { key: own, shared: false };
  const key = await ownersKey(given.by);
  return key && { key, shared: true };
}
/** Everyone else has drafts only, on their business's own key. */
const passFor = async (actor: Actor): Promise<Pass | null> => {
  const mine = await personal(actor);
  if (mine) return mine;
  const key = await aiKey(actor.organizationId);
  return key && { key, shared: false };
};

export const aiReady = async (actor: Actor) => !!(await passFor(actor));
export const personalAiReady = async (actor: Actor) => !!(await personal(actor));
/** Whether there's a Squall owner's key for the people the AI was given to. */
export const sharedAiReady = async (ownerId: string) => !!(await ownersKey(ownerId));

/** The training page, the assistant and the AI projection are only for people who were given the AI. */
export async function assertPersonalAi(actor: Actor) {
  if (!(await personalAiReady(actor))) throw precondition("This isn't switched on for your account.");
}

// Some links open private things (a proposal, a client's page) for whoever has them, so none leave with the words.
export const fence = (s: string, most = 6000) => `-----\n${s.replace(/https?:\/\/\S+/gi, "(a link)").replace(/-{5,}/g, "---").slice(0, most)}\n-----`;

const explained = async <T>(fn: () => Promise<T>) => {
  try {
    return await fn();
  } catch (e) {
    if (e instanceof AiError) throw precondition(e.message);
    throw e;
  }
};

export type Line = { say: (ask: AiAsk) => Promise<string>; json: <S extends z.ZodType>(ask: Omit<AiAsk, "json">, shape: S) => Promise<z.output<S>>; chat: (c: AiChat) => ReturnType<NonNullable<ReturnType<typeof aiProvider>["chat"]>> };

/** The AI, ready to answer for one thing a person asked for. Counts against the limit once, however many calls that takes. */
export async function openLine(actor: Actor, opts: { main?: boolean } = {}): Promise<Line> {
  const pass = await passFor(actor);
  if (!pass) throw precondition("Connect the free AI under Settings, Integrations first.");
  const { key, shared } = pass;
  if (shared && !(await rateLimit(`ai-day:${actor.userId}`, SHARED_A_DAY, 86_400))) throw precondition("That's all the free AI for today. It's back tomorrow. To get more, connect your own free key under Settings, Integrations.");
  if (!(await rateLimit(opts.main ? `ai-main:${actor.userId}` : `ai:${actor.organizationId}`, 15, 60))) throw precondition("That's a lot at once for the AI. Wait a minute and try again.");
  const say = (ask: AiAsk) => explained(() => aiProvider().complete(key, ask));
  return {
    say,
    json: async (ask, shape) => {
      const r = shape.safeParse(jsonIn(await say({ ...ask, json: true })));
      if (!r.success) throw precondition("The AI's answer didn't make sense this time. Try again.");
      return r.data;
    },
    chat: (c) =>
      explained(() => {
        const p = aiProvider();
        if (!p.chat) throw new AiError("busy", "The AI is busy. Try again in a moment.");
        return p.chat(key, c);
      }),
  };
}
