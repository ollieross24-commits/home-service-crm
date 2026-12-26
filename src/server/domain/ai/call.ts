import "server-only";
import type { z } from "zod";
import { AiError, aiKey, aiProvider, personalAiKey, type AiAsk, type AiChat, type AiSecret } from "@/server/integrations/ai";
import { rateLimit } from "@/server/security/rate-limit";
import { jsonIn } from "@/lib/ai-training";
import type { Actor } from "../_core/actor";
import { precondition } from "../_core/errors";
import { isPlatformOwner } from "../platform";

/** A Squall owner's own key works in every business they open, for them alone. Everyone else uses the business's key. */
const ownKey = async (actor: Actor) => (actor.userId && (await isPlatformOwner(actor)) ? personalAiKey(actor.userId) : null);
const keyFor = async (actor: Actor) => (await ownKey(actor)) ?? (await aiKey(actor.organizationId));

export const aiReady = async (actor: Actor) => !!(await keyFor(actor));
export const personalAiReady = async (actor: Actor) => !!(await ownKey(actor));

/** The training page, the assistant and the AI projection are only for somebody whose own key is connected. */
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

/** The AI, ready to answer for one thing a person asked for. Counts against the business's limit once, however many calls that takes. */
export async function openLine(actor: Actor): Promise<Line> {
  const key: AiSecret | null = await keyFor(actor);
  if (!key) throw precondition("Connect the free AI under Settings, Integrations first.");
  if (!(await rateLimit(`ai:${actor.organizationId}`, 15, 60))) throw precondition("That's a lot at once for the AI. Wait a minute and try again.");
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
