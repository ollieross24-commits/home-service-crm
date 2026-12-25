import { TZDate } from "@date-fns/tz";
import { addDays } from "date-fns";
import { emailPictures, shownWidth, swapPictures, type EmailCopies } from "./email-pictures";
import { escapeHtml } from "./html";
import { firstNameOf } from "./outbound";

/** Words, links and timing of messages to prospects. No database code, so the composer previews exactly what is sent. */

export type MessageVars = Record<string, string | null | undefined>;

/** What can go between {{ }} in a message, besides own fields ({{custom.trucks}}) and trigger links ({{link.price_list}}), saved details ({{saved.offer}}), booking pages ({{book.intro}}) and courses ({{course.setup}}). */
export const MESSAGE_TAGS = ["first_name", "company", "city", "niche", "my_name", "my_company", "my_phone", "website_report", "payment_link", "proposal_link", "portal_link"] as const;

export const prospectVars = (p: { contactName: string | null; company: string; city: string | null; niche: string | null; custom: Record<string, unknown> }, me: { name: string | null; company: string; phone: string | null }): MessageVars => ({
  // "Hi there" reads fine when nobody knows the name. Every other gap stops the message instead.
  // Names can come from a public form, so anything that looks like a web address isn't used either.
  first_name: /[:/@<>{}]|\w\.\w{2}/.test(firstNameOf(p.contactName)) ? "there" : firstNameOf(p.contactName) || "there",
  company: p.company,
  city: p.city,
  niche: p.niche,
  my_name: me.name ? firstNameOf(me.name) : me.company,
  my_company: me.company,
  my_phone: me.phone,
  ...Object.fromEntries(Object.entries(p.custom).map(([k, v]) => [`custom.${k}`, v === null || v === undefined ? null : String(v)])),
});

const TAG = /\{\{\s*([a-z_]+(?:\.[a-z0-9_]+)?)\s*\}\}/gi;

/** Fills a message in. `missing` lists what this prospect has no value for; such a message must not go out. */
export function fillMessage(text: string, vars: MessageVars): { text: string; missing: string[] } {
  const missing = new Set<string>();
  const out = text.replace(TAG, (m, k: string) => {
    const v = vars[k.toLowerCase()]?.trim();
    if (v) return v;
    missing.add(k.toLowerCase());
    return m;
  });
  return { text: out, missing: [...missing] };
}

export const tagsUsed = (text: string) => [...new Set([...text.matchAll(TAG)].map((m) => m[1].toLowerCase()))];

/** A web address on its own, or words with an address behind them: [Book a call](https://…). */
const LINK_RE = /\[([^[\]\n]{1,80})\]\((https?:\/\/[^\s<>"'()]+)\)|https?:\/\/[^\s<>"']+/gi;
type Piece = string | { url: string; words: string | null };

function pieces(text: string): Piece[] {
  const out: Piece[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK_RE)) {
    const url = m[2] ?? m[0].replace(/[.,;:!?)\]]+$/, "");
    if (!URL.canParse(url)) continue;
    if (m.index > at) out.push(text.slice(at, m.index));
    out.push({ url, words: m[1]?.trim() || null });
    at = m.index + (m[2] ? m[0].length : url.length);
  }
  if (at < text.length) out.push(text.slice(at));
  return out;
}

/** Web addresses in a message, in order and without repeats. */
export function linksIn(body: string): string[] {
  const urls = pieces(body).flatMap((p) => (typeof p === "string" ? [] : [p.url]));
  return [...new Set(urls)].slice(0, 20);
}

const NAMED = /\[([^[\]\n]{1,80})\]\(([^()\n]*)\)/g;
/** "[Book a call](address)" written out as "Book a call: address", for texts, the plain version of an email and lists. Pictures become what they show. */
export const plainWords = (body: string) => swapPictures(body, (p) => `[${p.alt ? `Picture: ${p.alt}` : "Picture"}]${p.to ? ` ${p.to}` : ""}`).replace(NAMED, (m, words: string, to: string) => (/^(https?:\/\/|\{\{)/i.test(to) ? `${words.trim()}: ${to}` : m));

const opens = (to: string) => /^\{\{\s*(website_report|payment_link|proposal_link|portal_link|(link|book|course|custom|saved)\.[a-z0-9_]+)\s*\}\}$/i.test(to) || (/^https?:\/\/[^\s<>"']+$/i.test(to) && URL.canParse(to));
/** The words of the first button whose address wouldn't work, if any. */
export function brokenButton(body: string): string | null {
  for (const [, words, to] of swapPictures(body, () => " ").matchAll(NAMED)) if (!opens(to)) return words;
  return null;
}
/** The same for buttons and pictures, named so a person can find it. */
export function brokenLink(body: string): string | null {
  const button = brokenButton(body);
  if (button) return `button “${button}”`;
  const picture = emailPictures(body).find((p) => p.to !== null && !opens(p.to));
  return picture ? (picture.alt ? `picture “${picture.alt}”` : "picture") : null;
}

/** How a button is written in a message. Both parts are cleaned, so it always reads back as one button. */
export const buttonText = (words: string, to: string) => `[${words.replace(/[[\]\s]+/g, " ").trim().slice(0, 80)}](${to.replaceAll("(", "%28").replaceAll(")", "%29")})`;

export type ButtonColors = { fill: string; ink: string };

/**
 * A plain, personal-looking email. `href` turns each address into the one that counts taps. Named links on a line of
 * their own become buttons, built from a table because Outlook ignores padding on links. A picture shows when `copies`
 * has it, and is left out otherwise. `room` is how wide the email is.
 */
export function emailBodyHtml(body: string, href: (url: string) => string, button: ButtonColors = { fill: "#0f766e", ink: "#ffffff" }, copies?: EmailCopies, room = 600): string {
  let html = "";
  let from = 0;
  for (const p of emailPictures(body)) {
    html += wordsHtml(body.slice(from, p.at), href, button);
    from = p.at + p.raw.length;
    const c = copies?.get(p.id);
    if (!c) continue;
    const w = shownWidth(c, room);
    const img = `<img src="${escapeHtml(c.src)}" alt="${escapeHtml(p.alt)}" width="${w}" style="display:block;width:100%;max-width:${w}px;height:auto;border:0;border-radius:8px;font-size:14px;color:#4b5563">`;
    const to = p.to && linksIn(p.to)[0];
    html += `<div style="margin:4px 0 18px">${to ? `<a href="${escapeHtml(href(to))}">${img}</a>` : img}</div>`;
  }
  return html + wordsHtml(body.slice(from), href, button);
}

function wordsHtml(body: string, href: (url: string) => string, button: ButtonColors): string {
  if (!body.trim()) return "";
  const line = (list: Piece[]) => list.map((p) => (typeof p === "string" ? escapeHtml(p) : `<a href="${escapeHtml(href(p.url))}">${escapeHtml(p.words ?? p.url)}</a>`)).join("");
  let html = "";
  for (const part of body.replace(/^\n+/, "").trimEnd().split(/\n{2,}/)) {
    let lines: string[] = [];
    const flush = () => {
      if (lines.length) html += `<p style="margin:0 0 14px">${lines.join("<br>")}</p>`;
      lines = [];
    };
    for (const l of part.split("\n")) {
      const [only, ...more] = pieces(l.trim());
      if (typeof only === "object" && only.words && !more.length) {
        flush();
        html += `<table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 18px"><tr><td bgcolor="${button.fill}" style="border-radius:8px;background:${button.fill}"><a href="${escapeHtml(href(only.url))}" style="display:inline-block;padding:12px 22px;color:${button.ink};font-weight:600;text-decoration:none">${escapeHtml(only.words)}</a></td></tr></table>`;
      } else lines.push(line(pieces(l)));
    }
    flush();
  }
  return html;
}

/** When an automatic text may go: now between 8 AM and 9 PM their time, otherwise the next 9 AM. */
export function textingTime(tz: string | null | undefined, now: Date): Date {
  let t: TZDate;
  try {
    t = new TZDate(now.getTime(), tz || "America/Toronto");
    if (Number.isNaN(t.getHours())) return now;
  } catch {
    return now;
  }
  if (t.getHours() >= 8 && t.getHours() < 21) return now;
  const day = t.getHours() >= 21 ? addDays(t, 1) : t;
  return new Date(new TZDate(day.getFullYear(), day.getMonth(), day.getDate(), 9, 0, 0, tz || "America/Toronto").getTime());
}

export const MESSAGE_STATUS: Record<string, { label: string; tone: "neutral" | "success" | "danger" | "warning" | "primary" }> = {
  scheduled: { label: "Waiting", tone: "primary" },
  sending: { label: "Sending", tone: "primary" },
  sent: { label: "Sent", tone: "success" },
  failed: { label: "Didn't send", tone: "danger" },
  skipped: { label: "Skipped", tone: "neutral" },
  canceled: { label: "Canceled", tone: "neutral" },
};
