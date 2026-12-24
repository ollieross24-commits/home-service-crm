import "server-only";
import { hookService } from "@/lib/social";

/**
 * Hands a post or a prospect to the business's own Make or Zapier account. For posts, those services already have the
 * networks' approval to post, so the business doesn't need an app of its own.
 */
export type HookPost = {
  event: "social_post";
  test: boolean;
  post_id: string;
  network: string;
  network_name: string;
  business: string;
  text: string;
  link: string | null;
  picture: string | null;
  pictures: string[];
  planned_for: string | null;
};
/** One prospect, for whatever the agency does with it in Make or Zapier. */
export type HookProspect = {
  event: "prospect";
  test: boolean;
  workflow: string;
  sent_at: string;
  prospect: { id: string; company: string; name: string | null; first_name: string | null; email: string | null; phone: string | null; website: string | null; city: string | null; region: string | null; stage: string; source: string | null; tags: string[]; fields: Record<string, unknown>; /** So the other side can respect what they said. */ consent: string | null; do_not_email: boolean; do_not_text: boolean; link: string };
};
/** ok = accepted. no = refused, so nothing went out. unsure = no clear answer, so it may have. */
export type HookResult = { state: "ok" } | { state: "no" | "unsure"; why: string };
export type HookSender = (url: string, body: HookPost | HookProspect) => Promise<HookResult>;

const send: HookSender = async (url, body) => {
  const service = hookService(url);
  if (!service) return { state: "no", why: "The saved address isn't a Make or Zapier webhook. Connect it again." };
  try {
    // Redirects aren't followed: only the address that was checked gets the post.
    const res = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body), redirect: "manual", signal: AbortSignal.timeout(10_000) });
    await res.body?.cancel().catch(() => {});
    if (res.ok) return { state: "ok" };
    if (res.status === 404 || res.status === 410) return { state: "no", why: `${service} doesn't know this address any more. Copy it again from ${service}.` };
    if (res.status === 429) return { state: "no", why: `${service} is over its limit for now.` };
    if (res.status >= 500) return { state: "unsure", why: `${service} had a problem (error ${res.status}).` };
    return { state: "no", why: `${service} didn't take it (error ${res.status}). Check that the scenario is switched on.` };
  } catch {
    return { state: "unsure", why: `${service} didn't answer in time.` };
  }
};

let override: HookSender | null = null;
export const setHookSenderForTests = (s: HookSender | null) => {
  override = s;
};
export const sendToHook: HookSender = (url, body) => (override ?? send)(url, body);
