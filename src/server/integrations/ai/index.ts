import "server-only";
import { clearPlatform, getConnection, getPlatform, removeConnection, saveConnection, setPlatform } from "../credentials";

/**
 * Drafts written by Cloudflare Workers AI, on each business's own free Cloudflare account. The free plan stops at a daily
 * allowance and returns an error instead of charging. Cloudflare says it neither trains on this content nor keeps it.
 */
export type AiAsk = { system: string; user: string; maxTokens: number };
export type AiProvider = { complete: (key: AiSecret, ask: AiAsk) => Promise<string> };
export type AiSecret = { accountId: string; token: string };
type AiMeta = { at: string };

/** Best free writing first, then a smaller one in case Cloudflare retires it. */
const MODELS = ["@cf/google/gemma-4-26b-a4b-it", "@cf/meta/llama-3.1-8b-instruct-fp8-fast"];

export class AiError extends Error {
  constructor(
    public reason: "key" | "limit" | "busy",
    message: string,
  ) {
    super(message);
  }
}

type Reply = { choices?: { message?: { content?: string | null } }[]; errors?: { code?: number; message?: string }[] };

async function ask(key: AiSecret, model: string, a: AiAsk): Promise<{ text?: string; status: number; codes: number[] }> {
  const res = await fetch(`https://api.cloudflare.com/client/v4/accounts/${key.accountId}/ai/v1/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key.token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ model, max_tokens: a.maxTokens, temperature: 0.4, messages: [{ role: "system", content: a.system }, { role: "user", content: a.user }] }),
    signal: AbortSignal.timeout(25_000),
  });
  const body = (await res.json().catch(() => ({}))) as Reply;
  return { text: body.choices?.[0]?.message?.content ?? undefined, status: res.status, codes: (body.errors ?? []).map((e) => e.code ?? 0) };
}

const cloudflare: AiProvider = {
  async complete(key, a) {
    for (const model of MODELS) {
      const r = await ask(key, model, a).catch(() => null);
      if (!r) throw new AiError("busy", "The AI took too long to answer. Try again in a moment.");
      if (r.status === 401 || r.status === 403) throw new AiError("key", "Cloudflare didn't accept the key. Connect it again under Settings, Integrations.");
      // 4006 is "used up today's free allowance"; a plain 429 is "slow down".
      if (r.codes.includes(4006)) throw new AiError("limit", "Today's free AI allowance is used up. It resets at midnight UTC.");
      if (r.status === 429) throw new AiError("busy", "The AI is busy. Try again in a moment.");
      const text = clean(r.text ?? "");
      if (text) return text;
    }
    throw new AiError("busy", "The AI didn't write anything. Try again in a moment.");
  },
};

/** Drops a model's thinking and any quote marks or label it wraps the answer in. */
export function clean(s: string) {
  return s
    .replace(/<think(ing)?>[\s\S]*?<\/think(ing)?>/gi, "")
    .trim()
    .replace(/^(draft|reply|text|message)\s*:\s*/i, "")
    .replace(/^"([\s\S]*)"$/, "$1")
    .replace(/\s*—\s*/g, ", ")
    .trim();
}

let override: AiProvider | null = null;
export const setAiProviderForTests = (p: AiProvider | null) => {
  override = p;
};
export const aiProvider = () => override ?? cloudflare;

const ACCOUNT = /^[a-f0-9]{32}$/;
const TOKEN = /^[A-Za-z0-9_-]{20,200}$/;

/** Tries the key once before it is saved, so a typo shows up now and not on the first draft. */
async function checkedKey(raw: AiSecret): Promise<AiSecret> {
  const accountId = raw.accountId.trim().toLowerCase();
  const token = raw.token.trim();
  if (!ACCOUNT.test(accountId)) throw new AiError("key", "The Account ID is 32 letters and numbers. Copy it from the Workers AI page in Cloudflare.");
  if (!TOKEN.test(token)) throw new AiError("key", "That doesn't look like a Cloudflare API token.");
  await aiProvider().complete({ accountId, token }, { system: "Answer with one word.", user: "Say hello.", maxTokens: 200 });
  return { accountId, token };
}

const now = (): AiMeta => ({ at: new Date().toISOString() });

export async function connectAi(organizationId: string, userId: string | null, raw: AiSecret) {
  await saveConnection(organizationId, "ai", now(), await checkedKey(raw), userId);
}

export const disconnectAi = (organizationId: string) => removeConnection(organizationId, "ai");

export async function aiKey(organizationId: string): Promise<AiSecret | null> {
  return (await getConnection<AiMeta, AiSecret>(organizationId, "ai").catch(() => null))?.secret ?? null;
}

/** One person's own key. It follows them into every business they open, and nobody else can use it. */
export async function connectPersonalAi(userId: string, raw: AiSecret) {
  await setPlatform(`ai:${userId}`, now(), await checkedKey(raw));
}

export const disconnectPersonalAi = (userId: string) => clearPlatform(`ai:${userId}`);

export async function personalAiKey(userId: string): Promise<AiSecret | null> {
  return (await getPlatform<AiMeta, AiSecret>(`ai:${userId}`).catch(() => null))?.secret ?? null;
}
