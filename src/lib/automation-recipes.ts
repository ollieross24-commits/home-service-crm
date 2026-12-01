/** The fixed set of automations a business can turn on. Shared by the server engine and the settings screen. */
export type RecipeKey = "review_request" | "appointment_reminder" | "invoice_overdue" | "estimate_follow_up" | "new_lead_reply";

export type Recipe = {
  key: RecipeKey;
  name: string;
  when: string;
  /** "after" = minutes after the trigger; "before" = minutes before the date (stored negative). */
  timing: "after" | "before";
  defaultOffsetMinutes: number;
  defaultChannel: "sms" | "email" | "sms_then_email";
  sms: string;
  emailSubject: string;
  email: string;
  /** Promotional in nature (CASL): needs the customer's opt-in and an opt-out line. */
  promotional: boolean;
  fields: string[];
};

export const RECIPES: Recipe[] = [
  {
    key: "appointment_reminder",
    name: "Appointment reminder",
    when: "Before a scheduled job",
    timing: "before",
    defaultOffsetMinutes: -24 * 60,
    defaultChannel: "sms_then_email",
    sms: "Hi {first_name}, a reminder that {company} is booked for {job_date} at {job_time} at {address}. Reply here if anything changes.",
    emailSubject: "Your appointment with {company} on {job_date}",
    email: "Hi {first_name},\n\nThis is a reminder that we're booked for {job_date} at {job_time} at {address}.\n\nIf anything changes, just reply to this email or call us.\n\n{company}",
    promotional: false,
    fields: ["first_name", "company", "job_date", "job_time", "address", "job_number"],
  },
  {
    key: "review_request",
    name: "Review request",
    when: "After a job is completed",
    timing: "after",
    defaultOffsetMinutes: 3 * 60,
    defaultChannel: "sms_then_email",
    sms: "Hi {first_name}, thanks for choosing {company}! If you were happy with the work, would you leave us a quick review? {review_link}",
    emailSubject: "How did we do, {first_name}?",
    email: "Hi {first_name},\n\nThanks for choosing {company}. If you were happy with the work, a quick review would mean a lot to us:\n\n{review_link}\n\nThank you!\n{company}",
    promotional: true,
    fields: ["first_name", "company", "review_link", "job_number"],
  },
  {
    key: "invoice_overdue",
    name: "Overdue invoice reminder",
    when: "After an invoice's due date",
    timing: "after",
    defaultOffsetMinutes: 3 * 24 * 60,
    defaultChannel: "sms_then_email",
    sms: "Hi {first_name}, a friendly reminder from {company}: invoice #{invoice_number} has {balance} outstanding (due {due_date}). Pay online: {invoice_link}",
    emailSubject: "Reminder: invoice #{invoice_number} from {company}",
    email: "Hi {first_name},\n\nA friendly reminder that invoice #{invoice_number} has {balance} outstanding (due {due_date}).\n\nView and pay online: {invoice_link}\n\nThank you,\n{company}",
    promotional: false,
    fields: ["first_name", "company", "invoice_number", "balance", "due_date", "invoice_link"],
  },
  {
    key: "estimate_follow_up",
    name: "Estimate follow-up",
    when: "After an estimate is sent and not yet answered",
    timing: "after",
    defaultOffsetMinutes: 3 * 24 * 60,
    defaultChannel: "sms_then_email",
    sms: "Hi {first_name}, just checking in on your estimate from {company} ({total}). You can review and accept it here: {estimate_link}. Any questions? Just reply.",
    emailSubject: "Your estimate from {company}",
    email: "Hi {first_name},\n\nJust checking in on estimate #{estimate_number} ({total}). You can review and accept it here:\n\n{estimate_link}\n\nAny questions? Just reply.\n\n{company}",
    promotional: false,
    fields: ["first_name", "company", "estimate_number", "total", "estimate_link"],
  },
  {
    key: "new_lead_reply",
    name: "Instant reply to new website leads",
    when: "When someone requests a quote online",
    timing: "after",
    defaultOffsetMinutes: 0,
    defaultChannel: "sms_then_email",
    sms: "Hi {first_name}, thanks for reaching out to {company}! We got your request and will get back to you shortly with a quote.",
    emailSubject: "Thanks for contacting {company}",
    email: "Hi {first_name},\n\nThanks for reaching out to {company}! We got your request and will get back to you shortly with a quote.\n\n{company}",
    promotional: false,
    fields: ["first_name", "company"],
  },
];

export const RECIPE = Object.fromEntries(RECIPES.map((r) => [r.key, r])) as Record<RecipeKey, Recipe>;

export function renderTemplate(t: string, vars: Record<string, string | null | undefined>) {
  return t.replace(/\{([a-z_]+)\}/g, (_, k: string) => vars[k] ?? "").replace(/[ \t]{2,}/g, " ").trim();
}
