import { z } from "zod";
import { OUTCOMES, OUTCOME_INFO, STAGES, STAGE_INFO } from "./outbound";

/** The filter rules behind smart lists. Kept free of database code so the page, the server and tests share one definition. */

export const CONSENT_BASES = ["express", "customer", "inquiry", "published"] as const;
export type ConsentBasis = (typeof CONSENT_BASES)[number];
export const CONSENT_INFO: Record<ConsentBasis, { label: string; hint: string }> = {
  express: { label: "They said yes", hint: "They agreed to get messages from you. Allows automatic emails and texts." },
  customer: { label: "Bought from you", hint: "Allows automatic emails for 2 years after the date below." },
  inquiry: { label: "Asked about your services", hint: "Allows automatic emails for 6 months after the date below." },
  published: { label: "Business email posted publicly", hint: "Their own site lists it, with no “no marketing” note, and your message is about their job. Allows automatic emails. Keep a screenshot." },
};

const DAY = 86_400_000;
/**
 * Whether an automatic (not hand-sent) marketing message may go out, following Canada's anti-spam law. Texts need
 * a clear yes. An inquiry lasts 6 months and a purchase 2 years; both lapse on their own.
 */
export function maySendAutomatically(
  channel: "email" | "sms",
  p: { consentBasis: string | null; consentAt: Date | null; dndEmail: boolean; dndSms: boolean },
  now = new Date(),
): { ok: true } | { ok: false; reason: string } {
  if (channel === "email" ? p.dndEmail : p.dndSms) return { ok: false, reason: channel === "email" ? "Asked not to be emailed" : "Asked not to be texted" };
  if (!p.consentBasis) return { ok: false, reason: "No consent recorded" };
  if (p.consentBasis === "express") return { ok: true };
  if (channel === "sms") return { ok: false, reason: "Texts need a clear yes from them" };
  if (p.consentBasis === "published") return { ok: true };
  if (!p.consentAt) return { ok: false, reason: "Consent has no date" };
  const days = p.consentBasis === "inquiry" ? 183 : 730;
  if (now.getTime() - p.consentAt.getTime() > days * DAY) return { ok: false, reason: p.consentBasis === "inquiry" ? "They asked over 6 months ago" : "They bought over 2 years ago" };
  return { ok: true };
}

export type FieldKind = "text" | "choice" | "number" | "days" | "yesno" | "tags";
export type FilterField = { key: string; label: string; kind: FieldKind; options?: { value: string; label: string }[] };

export const BASE_FIELDS: FilterField[] = [
  { key: "stage", label: "Stage", kind: "choice", options: STAGES.map((s) => ({ value: s, label: STAGE_INFO[s].label })) },
  { key: "tags", label: "Tag", kind: "tags" },
  { key: "listId", label: "Call list", kind: "choice" },
  { key: "ownerId", label: "Owner", kind: "choice" },
  { key: "niche", label: "Niche", kind: "text" },
  { key: "city", label: "City", kind: "text" },
  { key: "region", label: "State or province", kind: "text" },
  { key: "source", label: "Source", kind: "text" },
  { key: "company", label: "Business name", kind: "text" },
  { key: "title", label: "Job title", kind: "text" },
  { key: "email", label: "Email", kind: "text" },
  { key: "phone", label: "Phone", kind: "text" },
  { key: "website", label: "Website", kind: "text" },
  { key: "score", label: "Score", kind: "number" },
  { key: "attempts", label: "Tries", kind: "number" },
  { key: "lastOutcome", label: "Last call result", kind: "choice", options: OUTCOMES.map((o) => ({ value: o, label: OUTCOME_INFO[o].label })) },
  { key: "lastCalledAt", label: "Last called", kind: "days" },
  { key: "createdAt", label: "Added", kind: "days" },
  { key: "consentBasis", label: "Consent", kind: "choice", options: CONSENT_BASES.map((c) => ({ value: c, label: CONSENT_INFO[c].label })) },
  { key: "waiting", label: "Waiting for an answer", kind: "yesno" },
  { key: "openDeal", label: "Has an open deal", kind: "yesno" },
  { key: "emailFails", label: "Email doesn't work", kind: "yesno" },
  { key: "dnc", label: "Do not call", kind: "yesno" },
];

export const OPS: Record<FieldKind, { value: string; label: string; needs: boolean }[]> = {
  text: [
    { value: "contains", label: "contains", needs: true },
    { value: "is", label: "is", needs: true },
    { value: "empty", label: "is empty", needs: false },
    { value: "filled", label: "is filled in", needs: false },
  ],
  choice: [
    { value: "is", label: "is", needs: true },
    { value: "not", label: "is not", needs: true },
    { value: "empty", label: "is not set", needs: false },
    { value: "filled", label: "is set", needs: false },
  ],
  tags: [
    { value: "has", label: "includes", needs: true },
    { value: "lacks", label: "does not include", needs: true },
    { value: "empty", label: "has none", needs: false },
  ],
  number: [
    { value: "gte", label: "is at least", needs: true },
    { value: "lte", label: "is at most", needs: true },
    { value: "is", label: "is exactly", needs: true },
  ],
  days: [
    { value: "within", label: "in the last … days", needs: true },
    { value: "before", label: "more than … days ago", needs: true },
    { value: "empty", label: "never", needs: false },
  ],
  yesno: [
    { value: "yes", label: "yes", needs: false },
    { value: "no", label: "no", needs: false },
  ],
};

export const prospectRule = z.object({
  field: z.string().regex(/^(?:[a-zA-Z]{2,20}|custom\.[a-z0-9_]{1,40})$/),
  op: z.string().max(12),
  value: z.string().trim().max(120).default(""),
});
export type ProspectRule = z.infer<typeof prospectRule>;
export const prospectRules = z.array(prospectRule).max(12, "Use up to 12 rules");

export const customKind = (type: string): FieldKind => (type === "number" ? "number" : type === "select" ? "choice" : type === "checkbox" ? "yesno" : "text");

/** Rules travel in the page address as compact JSON. Anything malformed is dropped, never trusted. */
export function rulesFromParam(raw: string | undefined): ProspectRule[] {
  if (!raw) return [];
  try {
    const r = prospectRules.safeParse(JSON.parse(raw));
    return r.success ? r.data : [];
  } catch {
    return [];
  }
}
