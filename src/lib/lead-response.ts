import { renderTemplate } from "@/lib/automation-recipes";

/**
 * "Lead response": what Squall does the moment a customer reaches out. Three independent switches, all for every trade:
 * an alert to the owner, a quick text back to a new lead (speed to lead), and a text back to a missed call.
 */
export type LeadResponseSettings = {
  /** Text and/or email the owner right away when a lead comes in. */
  alert?: { sms?: boolean; email?: boolean; phone?: string; emailTo?: string };
  /** Auto-text a new lead a few minutes after they fill in the form. */
  speed?: { enabled: boolean; delayMinutes: number; message: string };
  /** Auto-text a caller whose call nobody picked up. */
  missed?: { enabled: boolean; delayMinutes: number; template: string; custom: string; useVoicemail: boolean; /** Also text callers an AI agent (Sona) answered, using what it heard. */ alsoAi?: boolean };
};

/** The longest wait offered. Keeps the promise "within 5 minutes" with room to spare. */
export const SPEED_DELAYS = [0, 1, 2, 3] as const;
export const MISSED_DELAYS = [1, 2, 3] as const;

export const SPEED_TEMPLATES: { key: string; label: string; body: string }[] = [
  { key: "got_it", label: "We got it", body: "Hi {first_name}, thanks for contacting {company}! We got your request and will reach out shortly." },
  { key: "quote", label: "Quote coming", body: "Hi {first_name}, it's {company}. We received your form and are putting your quote together. Expect to hear from us soon." },
  { key: "friendly", label: "Short and friendly", body: "Thanks {first_name}! {company} here. We got your message and will be in touch very soon." },
  { key: "hours", label: "Reply when we open", body: "Hi {first_name}, thanks for reaching out to {company}. We got your form and will get back to you first thing during business hours." },
];

export type MissedTemplate = { key: string; label: string; body: string; keywords: string[] };

/** Variables: {first_name}, {company}, {voicemail} (a short excerpt of what they said), {summary}. */
export const MISSED_TEMPLATES: MissedTemplate[] = [
  { key: "general", label: "Sorry we missed you", body: "Hi, this is {company}. Sorry we missed your call! What can we help you with? We'll get back to you as soon as we can.", keywords: [] },
  { key: "voicemail", label: "Got your voicemail", body: "Hi, this is {company}. We got your voicemail: \"{voicemail}\". We'll call you back shortly.", keywords: [] },
  { key: "quote", label: "Quote request", body: "Hi, {company} here. Sorry we missed your call. It sounds like you're after a quote. Reply with your address and what you need and we'll get you a price.", keywords: ["quote", "estimate", "price", "pricing", "how much", "cost", "availability", "available"] },
  { key: "reschedule", label: "Change or cancel a visit", body: "Hi, {company} here. Sorry we missed your call. If you need to change or cancel a visit, reply with your name and the date and we'll sort it out.", keywords: ["reschedule", "cancel", "change my", "move my", "postpone", "different day", "another day", "can't make"] },
  { key: "urgent", label: "Urgent or emergency", body: "Hi, {company} here. We saw your call and know it sounds urgent. Someone will call you back as soon as possible. If it's an emergency, please call your local emergency number.", keywords: ["urgent", "emergency", "asap", "right away", "immediately", "flood", "leak", "burst", "broken", "not working", "stuck"] },
  { key: "payment", label: "Invoice or payment", body: "Hi, {company} here. Sorry we missed your call about your account. Reply with your name and invoice number and we'll get back to you today.", keywords: ["invoice", "bill", "payment", "paid", "pay ", "receipt", "charge", "refund"] },
];

export const MISSED_TEMPLATE_KEYS = ["auto", "custom", ...MISSED_TEMPLATES.map((t) => t.key)] as const;

export const DEFAULT_LEAD_RESPONSE = {
  speed: { enabled: false, delayMinutes: 1, message: SPEED_TEMPLATES[0].body },
  missed: { enabled: false, delayMinutes: 2, template: "auto", custom: "", useVoicemail: true, alsoAi: true },
} as const;

/** Picks the best canned reply for what the caller said, by plain keyword matching (no AI). */
export function matchMissedTemplate(transcript: string | null | undefined): MissedTemplate {
  const general = MISSED_TEMPLATES[0];
  const t = ` ${(transcript ?? "").toLowerCase()} `;
  if (t.trim().length < 3) return general;
  let best: { tpl: MissedTemplate; hits: number } | null = null;
  // Urgent first: it should win a tie, so an "urgent quote" gets the urgent reply.
  const order = [...MISSED_TEMPLATES].sort((a, b) => (a.key === "urgent" ? -1 : b.key === "urgent" ? 1 : 0));
  for (const tpl of order) {
    const hits = tpl.keywords.filter((k) => t.includes(k)).length;
    if (hits && (!best || hits > best.hits)) best = { tpl, hits };
  }
  return best?.tpl ?? MISSED_TEMPLATES[1];
}

/** A caller's number can be faked, so what they said is never a way to text somebody else a link from this business. */
const noLinks = (s: string | null | undefined) =>
  (s ?? "")
    .replace(/(?:https?:\/\/|www\.)\S*/gi, "")
    .replace(/\b[\w-]+(?:\.[\w-]+)*\.[a-z]{2,}(?:\/\S*)?/gi, "")
    .replace(/\s+/g, " ")
    .trim();

/** First sentence-ish chunk of a transcript, short enough to quote in a text. */
export function voicemailExcerpt(transcript: string | null | undefined, max = 140): string {
  const t = noLinks(transcript);
  if (!t) return "";
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const stop = Math.max(cut.lastIndexOf(". "), cut.lastIndexOf("? "), cut.lastIndexOf("! "));
  return (stop > 40 ? cut.slice(0, stop + 1) : cut.replace(/\s+\S*$/, "") + "…").trim();
}

/** The text to send for a missed call. A template that quotes the voicemail falls back to "general" when there isn't one. */
export function composeMissedText(s: NonNullable<LeadResponseSettings["missed"]>, vars: { company: string; transcript?: string | null; summary?: string | null }) {
  const excerpt = s.useVoicemail ? voicemailExcerpt(vars.transcript) : "";
  const summary = s.useVoicemail ? noLinks(vars.summary).slice(0, 160) : "";
  let body: string;
  let used: string;
  if (s.template === "custom" && s.custom.trim()) {
    body = s.custom;
    used = "custom";
  } else {
    const tpl = s.template === "auto" ? matchMissedTemplate(s.useVoicemail ? `${vars.transcript ?? ""} ${vars.summary ?? ""}` : "") : (MISSED_TEMPLATES.find((t) => t.key === s.template) ?? MISSED_TEMPLATES[0]);
    const needsVoicemail = tpl.body.includes("{voicemail}");
    const t = needsVoicemail && !excerpt ? MISSED_TEMPLATES[0] : tpl;
    body = t.body;
    used = t.key;
  }
  const text = renderTemplate(body, { company: vars.company, voicemail: excerpt, summary, first_name: "" });
  return { text: text.slice(0, 600), template: used };
}
