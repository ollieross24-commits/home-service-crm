import { z } from "zod";
import { computeTotals } from "./money";
import { newId } from "./outbound-workflows";

/**
 * Proposals for outbound: what we'll do, what it costs once and every month, and the terms. The editor's preview, the
 * page a prospect signs and the record of what they signed all use the same shapes and the same sums.
 */

const id = z.string().regex(/^[a-z0-9]{4,12}$/);
export const itemInput = z.object({
  id,
  name: z.string().trim().max(160),
  details: z.string().trim().max(1000),
  quantity: z.number().int("Use whole numbers").min(1, "Use at least 1").max(1000),
  cents: z.number().int().min(0).max(100_000_000, "That price is too high"),
  monthly: z.boolean(),
  /** They can take it or leave it. */
  optional: z.boolean(),
});
export type ProposalItem = z.infer<typeof itemInput>;

/** What they pay right after they sign: a part of the one-time price, the first month, or both. Left out = nothing yet. */
export const payInput = z.object({ percent: z.number().int().min(0).max(100), firstMonth: z.boolean() });
export type ProposalPay = z.infer<typeof payInput>;

const uniqueIds = (rows: { id: string }[]) => new Set(rows.map((r) => r.id)).size === rows.length;
export const bodyInput = z.object({
  sections: z.array(z.object({ id, heading: z.string().trim().max(120), text: z.string().trim().max(6000) })).max(20, "Use up to 20 sections").refine(uniqueIds, "Two sections have the same id"),
  items: z.array(itemInput).max(40, "Use up to 40 lines").refine(uniqueIds, "Two lines have the same id"),
  /** Basis points, 1500 = 15%. 0 when no tax is charged. */
  taxBps: z.number().int().min(0).max(5000),
  taxName: z.string().trim().max(40),
  /** How long the monthly part runs at least. 0 = month to month. */
  months: z.number().int().min(0).max(60),
  terms: z.string().trim().max(20_000),
  pay: payInput.optional(),
});
export type ProposalBody = z.infer<typeof bodyInput>;

export type ProposalStatus = "draft" | "sent" | "signed" | "declined" | "withdrawn";
export const STATUS_LABEL: Record<ProposalStatus | "opened" | "expired", { label: string; tone: "neutral" | "info" | "success" | "danger" | "warning" }> = {
  draft: { label: "Draft", tone: "neutral" },
  sent: { label: "Sent", tone: "info" },
  opened: { label: "Opened", tone: "info" },
  signed: { label: "Signed", tone: "success" },
  declined: { label: "Turned down", tone: "danger" },
  withdrawn: { label: "Taken back", tone: "neutral" },
  expired: { label: "Expired", tone: "warning" },
};
/** Good through the end of its last day. `today` is the business's own date, yyyy-mm-dd. */
export const isExpired = (p: { status: string; validUntil: string | null }, today: string) => p.status === "sent" && Boolean(p.validUntil && p.validUntil < today);
export const shownStatus = (p: { status: string; validUntil: string | null; firstOpenedAt: unknown }, today: string): keyof typeof STATUS_LABEL => (isExpired(p, today) ? "expired" : p.status === "sent" && p.firstOpenedAt ? "opened" : (p.status as ProposalStatus));

/** What it comes to, once and every month, with the extras they picked. */
export function proposalTotals(b: Pick<ProposalBody, "items" | "taxBps">, chosen: readonly string[]) {
  const sum = (monthly: boolean) => {
    const t = computeTotals(b.items.filter((i) => i.monthly === monthly).map((i) => ({ quantity: i.quantity, unitPriceCents: i.cents, taxRateBps: b.taxBps || null, included: !i.optional || chosen.includes(i.id) })));
    return { subtotal: t.subtotalCents, tax: t.taxCents, total: t.totalCents };
  };
  return { once: sum(false), monthly: sum(true) };
}
/** The lines an invoice for it has: everything that's paid once, and the first month when that's asked for. */
export const invoiceLines = (b: Pick<ProposalBody, "items">, chosen: readonly string[], firstMonth: boolean) => b.items.filter((i) => (!i.optional || chosen.includes(i.id)) && (!i.monthly || firstMonth));

/** What's due right after signing, out of what the invoice comes to. Worked out the way the invoice is, to the cent. */
export function dueAtSigning(b: Pick<ProposalBody, "items" | "taxBps" | "pay">, chosen: readonly string[]): { now: number; total: number } {
  const none = { now: 0, total: 0 };
  if (!b.pay || (!b.pay.percent && !b.pay.firstMonth)) return none;
  const sum = (lines: ProposalItem[]) => computeTotals(lines.map((i) => ({ quantity: i.quantity, unitPriceCents: i.cents, taxRateBps: b.taxBps || null, included: true }))).totalCents;
  const total = sum(invoiceLines(b, chosen, b.pay.firstMonth));
  const once = sum(invoiceLines(b, chosen, false));
  const now = total - once + Math.round((once * b.pay.percent) / 100);
  // Cards can't be charged less than 50 cents.
  return now < 50 ? none : { now, total };
}
/** Says in words what's due, for the line under the price. */
export function payWords(b: Pick<ProposalBody, "items" | "pay">): string {
  if (!b.pay) return "";
  const { percent, firstMonth } = b.pay;
  const once = percent > 0 && b.items.some((i) => !i.monthly) ? (percent === 100 ? "the one-time price" : `${percent}% of the one-time price`) : "";
  const words = [once, firstMonth && b.items.some((i) => i.monthly) ? "the first month" : ""].filter(Boolean).join(" and ");
  return words.charAt(0).toUpperCase() + words.slice(1);
}
/** Only ids that are really extras on this proposal, in its own order. */
export const cleanChoice = (b: Pick<ProposalBody, "items">, chosen: readonly string[]) => b.items.filter((i) => i.optional && chosen.includes(i.id)).map((i) => i.id);

/** What's still missing before it can go out. */
export function proposalProblem(p: { title: string; body: ProposalBody }): string | null {
  if (!p.title.trim()) return "Give it a title";
  if (!p.body.items.length) return "Add what they're paying for";
  if (p.body.items.some((i) => !i.name)) return "Name every line in the price";
  const all = proposalTotals(p.body, p.body.items.map((i) => i.id));
  if (!all.once.total && !all.monthly.total) return "Put in a price";
  const words = [p.title, p.body.terms, ...p.body.sections.flatMap((s) => [s.heading, s.text]), ...p.body.items.flatMap((i) => [i.name, i.details])].join("\n");
  const gap = /\{\{.*?\}\}|\[[A-Z][^\]\n]{2,60}\]/.exec(words);
  return gap ? `Fill in ${gap[0]}` : null;
}

/** Puts the prospect's own details into a template's words. What isn't known stays visible, so it gets filled in. */
export function fillBody(title: string, b: ProposalBody, vars: Record<string, string | null | undefined>): { title: string; body: ProposalBody } {
  const f = (s: string) => s.replace(/\{\{\s*([a-z_]+(?:\.[a-z0-9_]+)?)\s*\}\}/gi, (m, k: string) => vars[k.toLowerCase()]?.trim() || m);
  return { title: f(title), body: { ...b, terms: f(b.terms), sections: b.sections.map((s) => ({ ...s, heading: f(s.heading), text: f(s.text) })), items: b.items.map((i) => ({ ...i, name: f(i.name), details: f(i.details) })) } };
}
/** A copy whose lines have their own ids. */
export const freshIds = (b: ProposalBody): ProposalBody => ({ ...b, sections: b.sections.map((s) => ({ ...s, id: newId() })), items: b.items.map((i) => ({ ...i, id: newId() })) });

export const newItem = (monthly: boolean): ProposalItem => ({ id: newId(), name: "", details: "", quantity: 1, cents: 0, monthly, optional: false });

// ---- Ready-made ----

type Start = { key: string; name: string; what: string; title: string; make: () => ProposalBody };
const section = (heading: string, text: string) => ({ id: newId(), heading, text });
const line = (name: string, details: string, monthly = false, optional = false): ProposalItem => ({ ...newItem(monthly), name, details, optional });
const TERMS = `## Payment
The one-time part is due when you sign, unless the price above says otherwise. The monthly part is billed on the same day each month, starting the day work begins.

## Changes
Anything not listed here is quoted separately before we start it.

## What we need from you
Photos, logins and answers to our questions within a week of us asking. Waiting longer moves the dates.

## Ending it
Either of us can end the monthly part with 30 days' written notice once any minimum term is over.

## Who owns what
Once it's paid for, the website, its words and its pictures are yours.`;

export const STARTS: Start[] = [
  {
    key: "website",
    name: "Website",
    what: "A one-time build with a monthly care plan as an extra.",
    title: "A new website for {{company}}",
    make: () => ({
      sections: [
        section("What you told us", "[What they said is not working today]"),
        section("What we'll do", "- Plan the pages with you\n- Write the words and place your own photos\n- Build it to load fast and work on phones\n- Set up a form and tap-to-call, and test both\n- Move your web address over and put it live"),
        section("When", "The first version is ready for you to look at [How many weeks] after you sign and send your photos. You get two rounds of changes."),
      ],
      items: [line("Website", "Design, writing, build and launch"), line("Care plan", "Hosting, updates, backups and small changes", true, true)],
      taxBps: 0, taxName: "", months: 0, terms: TERMS,
    }),
  },
  {
    key: "ads",
    name: "Ads and leads",
    what: "A setup fee and a monthly retainer with a minimum term.",
    title: "Getting {{company}} more calls",
    make: () => ({
      sections: [
        section("The goal", "[What they want more of, and by when]"),
        section("What we'll do each month", "- Run and adjust your ads\n- Keep a landing page that matches them\n- Send you every lead as it comes in\n- Go over the numbers with you on a call"),
        section("What we can't promise", "Nobody controls how many people search or what your competitors spend. We'll show you what each lead cost, and change what isn't working."),
      ],
      items: [line("Setup", "Accounts, tracking, landing page and first ads"), line("Management", "Everything listed above. What you spend on ads is separate and paid straight to Google or Meta.", true)],
      taxBps: 0, taxName: "", months: 3, terms: TERMS,
    }),
  },
  {
    key: "software",
    name: "Squall for their business",
    what: "Setup and a monthly price for their own Squall account.",
    title: "Squall for {{company}}",
    make: () => ({
      sections: [
        section("What you get", "- Your customers, jobs, quotes and invoices in one place\n- Online booking and reminders for your customers\n- A text back when you miss a call\n- An app your crew can use from their phones"),
        section("How we start", "We set up your account, bring in your customer list and walk your team through it on a call."),
      ],
      items: [line("Setup", "Account set up, customer list brought in and one training call"), line("Squall", "Your account and help when you need it", true)],
      taxBps: 0, taxName: "", months: 0, terms: TERMS.replace("\n\n## Who owns what\nOnce it's paid for, the website, its words and its pictures are yours.", "\n\n## Your data\nYour customers and records are yours. You can take a copy with you at any time."),
    }),
  },
];
export const BLANK: ProposalBody = { sections: [], items: [], taxBps: 0, taxName: "", months: 0, terms: "" };
