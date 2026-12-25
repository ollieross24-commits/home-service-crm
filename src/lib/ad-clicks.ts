/**
 * The mark an ad leaves on a link. Google and Meta only need it back to know which ad somebody came from, so nothing
 * else about the person has to go to them.
 */

export const CLICK_KINDS = ["gclid", "gbraid", "wbraid", "fbclid"] as const;
export type ClickKind = (typeof CLICK_KINDS)[number];
export type AdSite = "google" | "meta";
export type AdClick = { kind: ClickKind; id: string; /** When they tapped it, in milliseconds. */ at: number };

export const siteOf = (k: ClickKind): AdSite => (k === "fbclid" ? "meta" : "google");
/** Facebook marks every link somebody taps there, in an ad or not. */
export const SITE_NAME: Record<AdSite, string> = { google: "Google ads", meta: "Facebook or Instagram" };

/** Both only count a result within 90 days of the click. */
export const CLICK_DAYS = 90;
const ID = /^[A-Za-z0-9][A-Za-z0-9_.-]{9,499}$/;

/** What a browser says it kept. Anybody can send anything, so this only lets the right shape through. */
export function readClick(v: unknown, now = Date.now()): AdClick | null {
  if (!v || typeof v !== "object") return null;
  const { kind, id, at } = v as Record<string, unknown>;
  if (!CLICK_KINDS.includes(kind as ClickKind) || typeof id !== "string" || !ID.test(id)) return null;
  const t = Number(at);
  if (!Number.isFinite(t) || t < now - CLICK_DAYS * 86_400_000) return null;
  // A phone whose clock runs ahead still clicked before now.
  return { kind: kind as ClickKind, id, at: Math.min(t, now) };
}

/** The first mark on a link that counts. Google's come first, because a Google ad can lead through Facebook but not back. */
export function clickIn(search: URLSearchParams, now = Date.now()): AdClick | null {
  for (const kind of CLICK_KINDS) {
    const c = readClick({ kind, id: search.get(kind), at: now }, now);
    if (c) return c;
  }
  return null;
}

const KEPT = "squall-ad";
const kept = () => {
  try {
    return readClick(JSON.parse(sessionStorage.getItem(KEPT) ?? "null"));
  } catch {
    // Some browsers don't let a page keep anything. The link itself is still read when they send the form.
    return null;
  }
};
/** Kept in this tab only, so somebody who reads on before they book or buy still counts. */
export function keepClick() {
  const c = clickIn(new URLSearchParams(window.location.search));
  const old = kept();
  // Reloading the page isn't a new click.
  if (!c || (old?.kind === c.kind && old.id === c.id)) return;
  try {
    sessionStorage.setItem(KEPT, JSON.stringify(c));
  } catch {
    // Same as above.
  }
}
export const adClick = (): AdClick | null => kept() ?? clickIn(new URLSearchParams(window.location.search));

// ---- Results ----

export const GOALS = ["lead", "booked", "won", "bought"] as const;
export type Goal = (typeof GOALS)[number];
export type GoalSetup = Record<Goal, { on: boolean; name: string }>;
/** `name` is what the conversion is called in Google. `event` is what Meta calls the same thing, and that's fixed. */
export const GOAL_INFO: Record<Goal, { label: string; what: string; name: string; event: string }> = {
  lead: { label: "Leaves their details", what: "Sends a form, books, orders or joins a course.", name: "Lead", event: "Lead" },
  booked: { label: "Books a meeting", what: "On a booking page, or booked by your team.", name: "Meeting booked", event: "Schedule" },
  won: { label: "Becomes a client", what: "A deal is won.", name: "New client", event: "Subscribe" },
  bought: { label: "Buys something", what: "In your shop, or a paid meeting. Counts without tax. Payments you ask for don't count, because they're mostly for a deal.", name: "Purchase", event: "Purchase" },
};
export const FIRST_GOALS = Object.fromEntries(GOALS.map((g) => [g, { on: true, name: GOAL_INFO[g].name }])) as GoalSetup;

export type ResultRow = { kind: string; clickId: string; name: string; at: Date; valueCents: number | null; currency: string; id: string };
/** One line per result, with the headers Google's Data Manager fills in by itself. */
export function googleRows(rows: ResultRow[]): string[][] {
  return [
    ["Google Click ID", "GBRAID", "WBRAID", "Conversion Name", "Conversion Time", "Conversion Value", "Conversion Currency", "Order ID"],
    ...rows.map((r) => [
      ...(["gclid", "gbraid", "wbraid"] as const).map((k) => (r.kind === k ? r.clickId : "")),
      r.name,
      `${r.at.toISOString().slice(0, 19)}Z`,
      r.valueCents === null ? "" : (r.valueCents / 100).toFixed(2),
      r.valueCents === null ? "" : r.currency.toUpperCase(),
      r.id,
    ]),
  ];
}

export type MetaRow = { id: string; goal: Goal; at: Date; clickId: string; clickedAt: Date; page: string | null; agent: string | null; valueCents: number | null; currency: string };
/** Only the mark on the link and the browser it was opened in. No name, email address or phone number. */
export function metaEvents(rows: MetaRow[]) {
  return rows.map((r) => ({
    event_name: GOAL_INFO[r.goal].event,
    event_time: Math.floor(r.at.getTime() / 1000),
    event_id: r.id,
    action_source: "website",
    event_source_url: r.page ?? undefined,
    user_data: { fbc: `fb.1.${r.clickedAt.getTime()}.${r.clickId}`, client_user_agent: r.agent ?? undefined },
    ...(r.valueCents === null ? {} : { custom_data: { value: r.valueCents / 100, currency: r.currency.toUpperCase() } }),
  }));
}
