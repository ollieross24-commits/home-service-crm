import "server-only";
import { clearPlatform, getConnection, getPlatform, removeConnection, saveConnection, setPlatform } from "../credentials";

/**
 * Drafts written by Cloudflare Workers AI, on each business's own free Cloudflare account. The free plan stops at a daily
 * allowance and returns an error instead of charging. Cloudflare says it neither trains on this content nor keeps it.
 */
export type AiAsk = {
  system: string;
  user: string;
  maxTokens: number;
  /** The answer has to be one JSON object. */
  json?: boolean;
};
export type AiTool = { name: string; description: string; parameters: Record<string, unknown> };
export type AiCall = { id: string; name: string; args: unknown };
export type AiTurn = { role: "system" | "user"; content: string } | { role: "assistant"; content: string; calls?: AiCall[] } | { role: "tool"; callId: string; name: string; content: string };
export type AiChat = { turns: AiTurn[]; tools: AiTool[]; maxTokens: number };
export type AiProvider = {
  complete: (key: AiSecret, ask: AiAsk) => Promise<string>;
  /** A conversation in which the model may ask for tools. It only asks: running them is up to whoever called this. */
  chat?: (key: AiSecret, chat: AiChat) => Promise<{ text: string; calls: AiCall[] }>;
};
export type AiSecret = { accountId: string; token: string };
type AiMeta = { at: string };

/** Best free model first, then another one for when it is full or retired. Both are on the free plan and can use tools. */
const MODELS = ["@cf/google/gemma-4-26b-a4b-it", "@cf/zai-org/glm-4.7-flash"];
/** Cloudflare's own codes: today's free allowance is used up. */
const USED_UP = [3036, 4006];
/** No room right now, no such model, retired, or not on the free plan: worth trying the other model. */
const NEXT_MODEL = [3040, 3042, 5007, 5028, 5035];
const TIMEOUT = 40_000;
/** Cloudflare sometimes leaves a request hanging. Most answers take a few seconds, so after this long the other model is asked too. */
const PATIENCE = { short: 8_000, long: 18_000 };

export class AiError extends Error {
  constructor(
    public reason: "key" | "limit" | "busy",
    message: string,
  ) {
    super(message);
  }
}

type Reply = {
  choices?: { message?: { content?: string | null; tool_calls?: { id?: string; function?: { name?: string; arguments?: unknown } }[] | null } }[];
  errors?: { code?: number; message?: string }[];
};
type Body = { messages: unknown[]; max_tokens: number; tools?: unknown[]; response_format?: { type: "json_object" } };
type Answer = { status: number; codes: number[]; text: string; calls: AiCall[] };

async function post(key: AiSecret, model: string, body: Body, signal: AbortSignal): Promise<Answer> {
  const res = await fetch(`${process.env.CLOUDFLARE_API_URL || "https://api.cloudflare.com"}/client/v4/accounts/${key.accountId}/ai/v1/chat/completions`, {
    method: "POST",
    headers: { Authorization: `Bearer ${key.token}`, "Content-Type": "application/json" },
    // Both models think out loud first unless told not to. That took most of the wait, and could use up every word it was allowed.
    body: JSON.stringify({ model, temperature: 0.3, ...body, chat_template_kwargs: { enable_thinking: false } }),
    signal,
  });
  const r = (await res.json().catch(() => ({}))) as Reply;
  const m = r.choices?.[0]?.message;
  const calls = (m?.tool_calls ?? []).flatMap((c, i) => (c.function?.name ? [{ id: c.id || `call_${i}`, name: c.function.name, args: parsed(c.function.arguments) }] : []));
  return { status: res.status, codes: (r.errors ?? []).map((e) => e.code ?? 0), text: m?.content ?? "", calls };
}

const parsed = (v: unknown): unknown => {
  if (typeof v !== "string") return v ?? {};
  try {
    return JSON.parse(v || "{}");
  } catch {
    return null;
  }
};

/** One model's answer, or null when another model should be asked. */
async function askModel(key: AiSecret, model: string, body: Body, plain: Body | undefined, signal: AbortSignal): Promise<Answer | null> {
  let r = await post(key, model, body, signal);
  if (r.status === 400 && plain && !r.codes.some((c) => NEXT_MODEL.includes(c))) r = await post(key, model, plain, signal);
  if (r.codes.some((c) => USED_UP.includes(c))) throw new AiError("limit", "Today's free AI allowance is used up. It resets at midnight UTC.");
  if (r.codes.some((c) => NEXT_MODEL.includes(c))) return null;
  if (r.status === 401 || r.status === 403) throw new AiError("key", "Cloudflare didn't accept the key. Connect it again under Settings, Integrations.");
  return r.status !== 429 && (clean(r.text) || r.calls.length) ? r : null;
}

/**
 * Asks the first model, and the next one as soon as the first has no room or keeps us waiting. The first real answer
 * counts and the rest is called off. `plain` is a simpler way to ask, for a model that doesn't take the first one.
 */
async function answer(key: AiSecret, body: Body, plain?: Body): Promise<Answer> {
  const stop = new AbortController();
  const patience = body.max_tokens > 1000 ? PATIENCE.long : PATIENCE.short;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const end = setTimeout(() => stop.abort(), TIMEOUT);
  try {
    return await new Promise<Answer>((done, fail) => {
      let asked = 0;
      let open = 0;
      const next = () => {
        clearTimeout(timer);
        const model = MODELS[asked];
        if (!model) return;
        asked++;
        open++;
        if (asked < MODELS.length) timer = setTimeout(next, patience);
        askModel(key, model, body, plain, stop.signal)
          .catch((e) => {
            if (e instanceof AiError) fail(e);
            return null;
          })
          .then((r) => {
            open--;
            if (r) done(r);
            else if (stop.signal.aborted) fail(new AiError("busy", "The AI took too long to answer. Try again in a moment."));
            else if (asked < MODELS.length) next();
            else if (!open) fail(new AiError("busy", "The AI is busy. Try again in a moment."));
          });
      };
      next();
    });
  } finally {
    clearTimeout(timer);
    clearTimeout(end);
    stop.abort();
  }
}

const wire = (t: AiTurn) => {
  if (t.role === "tool") return { role: "tool", tool_call_id: t.callId, name: t.name, content: t.content };
  if (t.role === "assistant" && t.calls?.length) return { role: "assistant", content: t.content, tool_calls: t.calls.map((c) => ({ id: c.id, type: "function", function: { name: c.name, arguments: JSON.stringify(c.args ?? {}) } })) };
  return { role: t.role, content: t.content };
};
/** The same conversation with what was looked up written out as text. */
const flat = (turns: AiTurn[]) => {
  const out: { role: string; content: string }[] = [];
  for (const t of turns) {
    const m = t.role === "tool" ? { role: "user", content: `Result of ${t.name}:\n${t.content}` } : { role: t.role, content: t.role === "assistant" && t.calls?.length ? `${t.content} (looked up ${t.calls.map((c) => c.name).join(", ")})`.trim() : t.content };
    const last = out.at(-1);
    if (last && last.role === m.role) last.content += `\n\n${m.content}`;
    else out.push(m);
  }
  return out;
};

const cloudflare: AiProvider = {
  async complete(key, a) {
    const body: Body = { max_tokens: a.maxTokens, messages: [{ role: "system", content: a.system }, { role: "user", content: a.user }] };
    return clean((await answer(key, a.json ? { ...body, response_format: { type: "json_object" } } : body, a.json ? body : undefined)).text);
  },
  async chat(key, c) {
    const tools = c.tools.length ? c.tools.map((t) => ({ type: "function", function: t })) : undefined;
    const looked = c.turns.some((t) => t.role === "tool");
    const r = await answer(key, { max_tokens: c.maxTokens, messages: c.turns.map(wire), tools }, looked ? { max_tokens: c.maxTokens, messages: flat(c.turns), tools } : undefined);
    return { text: clean(r.text), calls: r.calls };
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
