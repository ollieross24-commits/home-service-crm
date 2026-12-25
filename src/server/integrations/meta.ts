import "server-only";

/** Meta's Conversions API. One fixed address, so what somebody pastes in can't send this anywhere else. */
const HOST = () => process.env.META_GRAPH_URL ?? "https://graph.facebook.com";
const VERSION = "v25.0";

export type MetaResult = { ok: true } | { ok: false; why: string };
export type MetaSender = (dataset: string, token: string, events: object[], testCode?: string) => Promise<MetaResult>;

const send: MetaSender = async (dataset, token, events, testCode) => {
  if (!/^\d{6,20}$/.test(dataset)) return { ok: false, why: "The dataset ID isn't right. Save it again." };
  try {
    // The token goes in the body. In the address it could end up in somebody's logs.
    const res = await fetch(`${HOST()}/${VERSION}/${dataset}/events`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ data: events, access_token: token, ...(testCode ? { test_event_code: testCode } : {}) }),
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
    });
    const said = (await res.json().catch(() => null)) as { events_received?: number; error?: { code?: number; error_user_msg?: string; message?: string } } | null;
    if (res.ok && said?.events_received) return { ok: true };
    const e = said?.error;
    if (e?.code === 190) return { ok: false, why: "Meta doesn't accept the access token any more. Make a new one in Events Manager and save it here." };
    if (e?.code === 100 && /does not exist|missing permission/i.test(e.message ?? "")) return { ok: false, why: "Meta can't find that dataset, or the token belongs to another one. Check both in Events Manager." };
    if (res.status === 429 || res.status >= 500 || !e) return { ok: false, why: "Meta had a problem. Squall tries again in an hour." };
    return { ok: false, why: `Meta said no: ${(e.error_user_msg ?? e.message ?? "no reason given").replaceAll(token, "…").replace(/\s+/g, " ").slice(0, 200)}` };
  } catch {
    return { ok: false, why: "Meta didn't answer in time. Squall tries again in an hour." };
  }
};

let override: MetaSender | null = null;
export const setMetaSenderForTests = (s: MetaSender | null) => {
  override = s;
};
export const sendToMeta: MetaSender = (...a) => (override ?? send)(...a);
