/**
 * "Lead response": what Squall does the moment a customer reaches out. Two independent switches, all for every trade:
 * an alert to the owner, and a quick text back to a new lead (speed to lead). Missed calls are handled in Quo.
 */
export type LeadResponseSettings = {
  /** Text and/or email the owner right away when a lead comes in. */
  alert?: { sms?: boolean; email?: boolean; phone?: string; emailTo?: string };
  /** Auto-text a new lead a few minutes after they fill in the form. */
  speed?: { enabled: boolean; delayMinutes: number; message: string };
};

/** The longest wait offered. Keeps the promise "within 5 minutes" with room to spare. */
export const SPEED_DELAYS = [0, 1, 2, 3] as const;

export const SPEED_TEMPLATES: { key: string; label: string; body: string }[] = [
  { key: "got_it", label: "We got it", body: "Hi {first_name}, thanks for contacting {company}! We got your request and will reach out shortly." },
  { key: "quote", label: "Quote coming", body: "Hi {first_name}, it's {company}. We received your form and are putting your quote together. Expect to hear from us soon." },
  { key: "friendly", label: "Short and friendly", body: "Thanks {first_name}! {company} here. We got your message and will be in touch very soon." },
  { key: "hours", label: "Reply when we open", body: "Hi {first_name}, thanks for reaching out to {company}. We got your form and will get back to you first thing during business hours." },
];

export const DEFAULT_LEAD_RESPONSE = {
  speed: { enabled: false, delayMinutes: 1, message: SPEED_TEMPLATES[0].body },
} as const;
