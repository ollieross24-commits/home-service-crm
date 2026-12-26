import { PERMISSION_GROUPS, type Permission } from "@/server/auth/permissions";
import { formatMoney } from "@/lib/money";
import { formatInTz } from "@/lib/dates";
import { formatPhone } from "@/lib/phone";

/**
 * How the history of changes reads: what each table is called, where it lives, who may see it, and which columns show
 * their old and new value. A column that isn't listed only ever shows that it changed, never what it held.
 */

export type Row = Record<string, unknown>;

export const HISTORY_GROUPS = {
  customers: "Customers and leads",
  outbound: "Outbound",
  work: "Jobs, plans and schedule",
  money: "Money",
  messages: "Messages and marketing",
  team: "Team and access",
  pay: "Pay",
  vending: "Vending and canvassing",
  settings: "Settings",
} as const;
export type HistoryGroup = keyof typeof HISTORY_GROUPS;

type RefTo = "user" | "customer" | "prospect" | "invoice" | "role" | "leadStage" | "outboundStage" | "list";
type As = "text" | "phone" | "money" | "date" | "time" | "yesno" | "bps" | "percent" | "minutes" | "choice" | "list" | "permissions" | { ref: RefTo };
type Field = { label: string; as: As };

export type Thing = {
  one: string;
  many: string;
  group: HistoryGroup;
  /** What somebody has to be allowed to see to read about these. */
  needs: Permission;
  /** Hangs off another record: `ATTACHED` says who may read about it, going by what it's attached to. */
  attached?: boolean;
  /** Only for the person who runs Squall, like the pages themselves. */
  platform?: boolean;
  href?: (id: string, row: Row) => string | null;
  /** Columns that say which one it was, when it isn't the usual name, title or number. */
  by?: string[];
  fields?: Record<string, Field>;
};

const F = (label: string, as: As = "text"): Field => ({ label, as });
const byId = (base: string) => (id: string) => `${base}/${id}`;
const at = (path: string) => () => path;

/** Columns that mean the same thing wherever they turn up. */
const COMMON: Record<string, Field> = {
  name: F("Name"), title: F("Title"), display_name: F("Name"), first_name: F("First name"), last_name: F("Last name"), company_name: F("Company"), company: F("Company"),
  contact_name: F("Contact"), legal_name: F("Legal name"), email: F("Email"), phone: F("Phone", "phone"), alt_phone: F("Second phone", "phone"), website: F("Website"), slug: F("Web address"), code: F("Code"),
  address_line1: F("Address"), address_line2: F("Unit"), city: F("City"), province: F("Province"), region: F("State or province"), postal_code: F("Postal code"), timezone: F("Time zone", "choice"),
  status: F("Status", "choice"), type: F("Type", "choice"), kind: F("Kind", "choice"), channel: F("Sent by", "choice"), source: F("Source", "choice"), method: F("Paid by", "choice"), frequency: F("How often", "choice"),
  active: F("In use", "yesno"), enabled: F("Switched on", "yesno"), archived: F("Archived", "yesno"), live: F("Live", "yesno"), listed: F("Listed", "yesno"), is_default: F("Standard", "yesno"), taxable: F("Taxed", "yesno"),
  tags: F("Tags", "list"), tag: F("Tag"), niche: F("Niche"), quantity: F("Quantity"), currency: F("Currency"),
  owner_id: F("Owner", { ref: "user" }), assigned_to: F("Assigned to", { ref: "user" }), salesperson_id: F("Salesperson", { ref: "user" }), user_id: F("Person", { ref: "user" }), customer_id: F("Customer", { ref: "customer" }), prospect_id: F("Prospect", { ref: "prospect" }), invoice_id: F("Invoice", { ref: "invoice" }),
  price_cents: F("Price", "money"), amount_cents: F("Amount", "money"), total_cents: F("Total", "money"), subtotal_cents: F("Before tax", "money"), tax_cents: F("Tax", "money"), discount_cents: F("Discount", "money"), setup_cents: F("Setup fee", "money"), setup_fee_cents: F("Setup fee", "money"), monthly_cents: F("Monthly", "money"),
  amount_paid_cents: F("Paid so far", "money"), amount_refunded_cents: F("Refunded", "money"), tip_cents: F("Tip", "money"), shipping_cents: F("Delivery", "money"), default_price_cents: F("Price", "money"), estimated_value_cents: F("Estimated value", "money"),
  due_date: F("Due", "date"), valid_until: F("Good until", "date"), start_date: F("Starts", "date"), end_date: F("Ends", "date"), incurred_on: F("Date", "date"), paid_on: F("Paid on", "date"), ends_on: F("Ends", "date"), date_from: F("From", "date"), date_to: F("To", "date"),
  starts_at: F("Starts", "time"), ends_at: F("Ends", "time"), sent_at: F("Sent", "time"), paid_at: F("Paid", "time"), signed_at: F("Signed", "time"), accepted_at: F("Accepted", "time"), declined_at: F("Declined", "time"), completed_at: F("Finished", "time"), started_at: F("Started", "time"), cancelled_at: F("Cancelled", "time"), voided_at: F("Voided", "time"), scheduled_at: F("Planned for", "time"), approved_at: F("Approved", "time"), published_at: F("Published", "time"),
  clock_in_at: F("Clocked in", "time"), clock_out_at: F("Clocked out", "time"), break_minutes: F("Break", "minutes"),
  decline_reason: F("Reason"), cancel_reason: F("Reason"), void_reason: F("Reason"), lost_reason: F("Reason lost"), reason: F("Reason", "choice"), vendor: F("From"), payment_status: F("Payment", "choice"),
  rate_bps: F("Rate", "bps"), commission_bps: F("Commission", "bps"), discount_percent: F("Discount", "percent"), percent: F("Percent off", "percent"),
  term_months: F("Months"), trial_days: F("Free days"), max_people: F("People allowed"), stock: F("In stock"), max_uses: F("Uses allowed"), expected_close: F("Expected to close", "date"), next_call_at: F("Next call", "time"),
  dnc: F("Do not call", "yesno"), dnd_email: F("Emails stopped", "yesno"), dnd_sms: F("Texts stopped", "yesno"), email_opt_in: F("Emails allowed", "yesno"), sms_opt_in: F("Texts allowed", "yesno"), auto_renew: F("Renews by itself", "yesno"), revoked_at: F("Removed", "time"),
};

/** What a new status writes down next to itself. */
const STAMPS = new Set(["sent_at", "paid_at", "signed_at", "accepted_at", "declined_at", "completed_at", "started_at", "cancelled_at", "voided_at", "approved_at", "published_at"].map((k) => COMMON[k].label));

/** Names for columns whose value stays out of the history page. */
const NAMED: Record<string, string> = {
  settings: "Settings", branding: "Colours and look", business_hours: "Opening hours", logo_data: "Logo", logo_url: "Logo", photo_data: "Photo", industries: "What the business does", calendar_token: "Private calendar address", secret: "Password", credentials_encrypted: "Connection", config: "Connection settings", meta: "Connection settings",
  notes: "Notes", internal_notes: "Notes for the team", instructions: "Instructions", message: "Message", terms: "Terms", description: "Description", body: "Text", custom_fields: "Extra fields", custom: "Extra fields", address_id: "Address", crew_id: "Crew", job_id: "Job", steps: "Steps", trigger: "What starts it", blocks: "Page content", sections: "Lessons", form: "Form", style: "Look", fields: "Questions", questions: "Questions",
  hours: "Hours", hidden: "Hidden", audience: "Who gets it", segment: "Who gets it", sms_body: "Text message", sms_template: "Text message", email_body: "Email", email_subject: "Email subject", email_template: "Email", tax_number: "Tax number", polygon: "Area on the map", shape: "Area on the map", access_notes: "How to get in", value: "Value", options: "Choices", completed_by: "Finished by", host_ids: "Hosts", includes: "What's included", sin_encrypted: "SIN", sin_last3: "SIN", signature_id: "Signature", public_token: "Private link", portal_token: "Private link", token: "Private link", token_hash: "Private link", receipt_file_id: "Receipt", permissions: "Permissions", image_data: "Picture", pay_to: "Where to pay",
  marketing_consent_at: "Consent to marketing", marketing_consent_source: "Consent to marketing", consent_basis: "Consent", consent_note: "Consent", consent_at: "Consent",
};

/** The parts of the company's settings, in the words the settings pages use. */
const SETTING: Record<string, string> = {
  agreementsSeeded: "", agreementsVersion: "", staffAgreementsSeeded: "", onboarding: "", plan: "Squall plan", vendingFeedToken: "Card reader link", ownProspectsOnly: "Who sees which prospects", roleMenus: "Menus per role", reviews: "Review requests", googleReviewUrl: "Google review link", webChat: "Website chat", leadResponse: "Lead response", referrals: "Referrals", giftCertificates: "Gift certificates",
  documents: "Look of invoices and estimates", paymentInstructions: "How to pay", chargeTax: "Adding tax", weather: "Weather warnings", monthlyRevenueGoalCents: "Revenue goal", goalPlan: "Revenue goal", forecastPlan: "Forecast", lighting: "Lighting prices", metaPixelId: "Meta Pixel", confirmationTerms: "Booking terms", onboardingSigner: "Who signs agreements",
};

/** Not worth a line: bookkeeping between tables, or said by another column. */
const SKIP = new Set(["id", "organization_id", "created_at", "updated_at", "created_by", "phone_normalized", "lat", "lng", "sort_order", "sort", "stage_changed_at", "last_contacted_at", "version", "active_version_id", "key_version", "normalized", "logo_type", "photo_type", "photo_url", "deleted_at", "archived_at", "merged_into_id", "recorded_by", "approved_by", "locked_by_pay_run_id", "closed_at", "finished_at", "consented_at", "admin_note", "discount_note", "billing_coupon_id", "portal_key", "unchecked"]);


const T = (one: string, many: string, group: HistoryGroup, needs: Permission, more: Partial<Thing> = {}): Thing => ({ one, many, group, needs, ...more });

export const THINGS: Record<string, Thing> = {
  // Customers and leads
  customers: T("customer", "customers", "customers", "customers.view", { href: byId("/customers") }),
  leads: T("lead", "leads", "customers", "leads.view", { href: byId("/leads"), fields: { stage_id: F("Stage", { ref: "leadStage" }) } }),
  lead_stages: T("lead stage", "lead stages", "settings", "settings.view", { href: at("/settings/customization") }),
  lead_sources: T("lead source", "lead sources", "settings", "settings.view", { href: at("/settings/customization") }),
  customer_vehicles: T("vehicle", "vehicles", "customers", "customers.view", { by: ["make", "model"], href: (_, r) => (r.customer_id ? `/customers/${r.customer_id}` : null) }),
  customer_payment_profiles: T("saved card", "saved cards", "customers", "customers.view", { by: ["customer_id"], href: (_, r) => (r.customer_id ? `/customers/${r.customer_id}` : null) }),
  files: T("file", "files", "customers", "audit.view", { attached: true, by: ["filename"], fields: { shared_at: F("On their client page since", "time") } }),
  notes: T("note", "notes", "customers", "audit.view", { attached: true, by: [] }),
  signatures: T("signature", "signatures", "customers", "audit.view", { attached: true, by: ["signer_name"] }),
  gift_certificates: T("gift certificate", "gift certificates", "money", "invoices.view", { by: ["to_name"], href: byId("/gift-certificates"), fields: { value_cents: F("Worth", "money"), used_cents: F("Used", "money") } }),

  // Jobs, plans and schedule
  jobs: T("job", "jobs", "work", "jobs.view", { by: ["number", "title"], href: byId("/jobs") }),
  service_plans: T("service plan", "service plans", "work", "service_plans.view", { by: ["name", "number"], href: byId("/service-plans"), fields: { per_visit_subtotal_cents: F("Price per visit", "money"), contract_value_cents: F("Worth", "money") } }),
  agreements: T("service agreement", "service agreements", "work", "service_plans.view", { by: [], href: (_, r) => (r.plan_id ? `/service-plans/${r.plan_id}` : null) }),
  agreement_templates: T("agreement template", "agreement templates", "work", "service_plans.view", { href: byId("/service-plans/templates") }),
  booking_blocks: T("blocked time", "blocked times", "work", "calendar.view", { by: ["note", "date_from"], href: at("/calendar") }),
  crews: T("crew", "crews", "work", "team.view"),
  bin_pickup_zones: T("pickup zone", "pickup zones", "work", "jobs.view", { href: at("/bins") }),
  snow_clients: T("snow client", "snow clients", "work", "jobs.view", { by: ["customer_id"], href: at("/snow"), fields: { contract: F("Contract", "choice") } }),
  light_installs: T("light install", "light installs", "work", "jobs.view", { by: ["customer_id"], href: at("/lighting/installs") }),
  light_measurements: T("roof measurement", "roof measurements", "work", "estimates.view", { by: ["label", "customer_id"], href: byId("/lighting/measure") }),
  light_mockups: T("light mockup", "light mockups", "work", "estimates.view", { by: ["label", "customer_id"], href: byId("/lighting/mockup") }),

  // Money
  estimates: T("estimate", "estimates", "money", "estimates.view", { by: ["number", "title"], href: byId("/estimates") }),
  invoices: T("invoice", "invoices", "money", "invoices.view", { by: ["number"], href: byId("/invoices") }),
  payments: T("payment", "payments", "money", "payments.view", { by: ["amount_cents", "customer_id"], href: (_, r) => (r.invoice_id ? `/invoices/${r.invoice_id}` : null) }),
  refunds: T("refund", "refunds", "money", "payments.view", { by: ["amount_cents"], href: at("/payments") }),
  disputes: T("card dispute", "card disputes", "money", "payments.view", { by: ["amount_cents"], href: at("/payments") }),
  expenses: T("expense", "expenses", "money", "expenses.view", { by: ["vendor", "total_cents"], href: at("/expenses") }),
  ledger_accounts: T("bookkeeping account", "bookkeeping accounts", "money", "accounting.view", { href: at("/profit") }),
  tax_rates: T("tax rate", "tax rates", "money", "settings.view", { href: at("/settings/taxes") }),
  services: T("price book item", "price book items", "money", "settings.view", { href: at("/settings/pricebook") }),

  // Messages and marketing
  conversations: T("conversation", "conversations", "messages", "inbox.view", { by: ["contact_name", "customer_id", "prospect_id"], href: byId("/inbox") }),
  conversation_notes: T("team note", "team notes", "messages", "inbox.view", { by: [], href: (_, r) => (r.conversation_id ? `/inbox/${r.conversation_id}` : null) }),
  chat_channels: T("team chat", "team chats", "messages", "inbox.team_chat", { by: [], href: at("/inbox") }),
  message_templates: T("saved message", "saved messages", "messages", "inbox.view"),
  messaging_numbers: T("texting number", "texting numbers", "messages", "settings.view", { by: ["label"], href: at("/settings/integrations") }),
  campaigns: T("campaign", "campaigns", "messages", "marketing.view", { href: byId("/marketing"), fields: { recipient_count: F("People") } }),
  automations: T("automation", "automations", "messages", "automations.view", { href: byId("/automations") }),
  web_forms: T("website form", "website forms", "messages", "settings.view", { href: byId("/settings/forms") }),

  // Team and access
  memberships: T("team member", "team members", "team", "team.view", { by: ["user_id"], href: (_, r) => (r.user_id ? `/team/${r.user_id}` : null), fields: { role_id: F("Role", { ref: "role" }) } }),
  roles: T("role", "roles", "team", "team.view", { href: at("/team"), fields: { permissions: F("Permissions", "permissions") } }),
  invitations: T("invitation", "invitations", "team", "team.view", { by: ["name", "email"], href: at("/team"), fields: { role_id: F("Role", { ref: "role" }) } }),
  staff_agreements: T("staff agreement", "staff agreements", "team", "team.manage", { by: ["user_id", "title"], href: (_, r) => (r.user_id ? `/team/${r.user_id}` : null) }),
  onboarding_items: T("welcome step", "welcome steps", "team", "team.view", { href: at("/onboarding") }),
  onboarding_completions: T("finished welcome step", "finished welcome steps", "team", "team.view", { by: ["user_id"], href: at("/onboarding") }),
  time_entries: T("time entry", "time entries", "team", "team.manage_time", { by: ["user_id"], href: at("/time") }),
  ai_notes: T("thing the AI knows", "things the AI knows", "settings", "settings.view", { by: ["body", "question"], href: at("/settings/ai") }),
  mcp_links: T("Claude or ChatGPT link", "Claude or ChatGPT links", "team", "settings.view", { by: ["name", "user_id"], href: at("/settings/connect-ai"), fields: { allow_changes: F("May make changes", "yesno") } }),

  // Pay
  employee_profiles: T("payroll profile", "payroll profiles", "pay", "payroll.view", { by: ["user_id"], href: (_, r) => (r.user_id ? `/team/${r.user_id}` : null), fields: { hire_date: F("Hired", "date") } }),
  pay_rates: T("pay rate", "pay rates", "pay", "payroll.view", { by: ["user_id"], href: (_, r) => (r.user_id ? `/team/${r.user_id}` : null), fields: { effective_from: F("From", "date"), effective_to: F("Until", "date") } }),
  pay_adjustments: T("pay adjustment", "pay adjustments", "pay", "payroll.view", { by: ["user_id"], href: at("/payroll") }),
  pay_runs: T("pay run", "pay runs", "pay", "payroll.view", { by: ["pay_date"], href: byId("/payroll"), fields: { pay_date: F("Pay day", "date"), period_start: F("From", "date"), period_end: F("To", "date") } }),
  pay_stubs: T("pay stub", "pay stubs", "pay", "payroll.view", { by: ["user_id"], href: (_, r) => (r.pay_run_id ? `/payroll/${r.pay_run_id}` : null), fields: { gross_cents: F("Gross", "money"), net_cents: F("Take home", "money") } }),
  payroll_rule_sets: T("payroll tax table", "payroll tax tables", "pay", "payroll.view", { by: ["jurisdiction", "edition"], href: at("/payroll") }),
  remittances: T("tax remittance", "tax remittances", "pay", "payroll.view", { by: ["period"], href: at("/payroll"), fields: { amount_due_cents: F("Due", "money"), remitted_on: F("Sent", "date") } }),

  // Vending and canvassing
  vending_machines: T("vending machine", "vending machines", "vending", "vending.view", { by: ["name", "code"], href: byId("/vending/machines") }),
  vending_sites: T("vending location", "vending locations", "vending", "vending.view", { href: byId("/vending/locations"), fields: { flat_monthly_cents: F("Rent a month", "money") } }),
  vending_products: T("vending product", "vending products", "vending", "vending.view", { href: at("/vending"), fields: { unit_cost_cents: F("Cost", "money") } }),
  machine_revenue: T("machine sales entry", "machine sales entries", "vending", "vending.view", { by: ["gross_cents", "period_end"], href: (_, r) => (r.machine_id ? `/vending/machines/${r.machine_id}` : null), fields: { gross_cents: F("Sales", "money"), period_end: F("To", "date") } }),
  host_payouts: T("host payout", "host payouts", "vending", "vending.payouts", { by: ["amount_cents"], href: at("/vending") }),
  territories: T("territory", "territories", "vending", "canvassing.view", { href: at("/canvassing") }),
  canvass_statuses: T("door result", "door results", "vending", "canvassing.view", { by: ["label"], href: at("/canvassing") }),

  // Settings
  organizations: T("company settings", "company settings", "settings", "settings.view", { by: [], href: at("/settings") }),
  integrations: T("connection", "connections", "settings", "settings.view", { by: ["provider"], href: at("/settings/integrations"), fields: { provider: F("Service", "choice") } }),
  integration_connections: T("connection", "connections", "settings", "settings.view", { by: ["provider"], href: at("/settings/integrations"), fields: { provider: F("Service", "choice") } }),

  // Outbound
  outbound_prospects: T("prospect", "prospects", "outbound", "leads.view", { by: ["company"], href: byId("/outbound/prospects"), fields: { stage: F("Stage", "choice"), list_id: F("List", { ref: "list" }), portal_off: F("Client page turned off", "yesno") } }),
  outbound_people: T("contact", "contacts", "outbound", "leads.view", { by: ["name", "email"], href: (_, r) => (r.prospect_id ? `/outbound/prospects/${r.prospect_id}` : null) }),
  outbound_notes: T("prospect note", "prospect notes", "outbound", "leads.view", { by: ["prospect_id"], href: (_, r) => (r.prospect_id ? `/outbound/prospects/${r.prospect_id}` : null) }),
  outbound_deals: T("deal", "deals", "outbound", "leads.view", { href: (_, r) => (r.prospect_id ? `/outbound/prospects/${r.prospect_id}` : "/outbound/pipeline"), fields: { stage_id: F("Stage", { ref: "outboundStage" }) } }),
  outbound_lists: T("list", "lists", "outbound", "leads.view", { href: at("/outbound/prospects") }),
  outbound_pipelines: T("pipeline", "pipelines", "outbound", "leads.view", { href: at("/outbound/pipeline") }),
  outbound_stages: T("deal stage", "deal stages", "outbound", "leads.view", { href: at("/outbound/pipeline"), fields: { probability: F("Chance", "percent") } }),
  outbound_scripts: T("script", "scripts", "outbound", "leads.view", { href: at("/outbound/scripts") }),
  outbound_workflows: T("workflow", "workflows", "outbound", "leads.view", { href: byId("/outbound/workflows"), fields: { enabled_at: F("Switched on", "time") } }),
  outbound_saved: T("saved detail", "saved details", "outbound", "leads.view", { href: at("/outbound/messages") }),
  outbound_fields: T("extra field", "extra fields", "outbound", "leads.view", { by: ["label"], href: at("/outbound/prospects") }),
  outbound_links: T("tracked link", "tracked links", "outbound", "leads.view", { href: at("/outbound/messages"), fields: { url: F("Goes to") } }),
  outbound_goals: T("goal", "goals", "outbound", "leads.view", { by: ["user_id"], href: at("/outbound"), fields: { dials: F("Calls"), meetings: F("Meetings") } }),
  outbound_proposals: T("proposal", "proposals", "outbound", "leads.view", { by: ["number", "company"], href: byId("/outbound/proposals") }),
  outbound_proposal_templates: T("proposal template", "proposal templates", "outbound", "leads.view", { href: at("/outbound/proposals") }),
  outbound_file_requests: T("file you asked for", "files you asked for", "outbound", "leads.view", { by: ["what"], href: (_, r) => (r.prospect_id ? `/outbound/prospects/${r.prospect_id}` : null), fields: { done_at: F("Came in", "time") } }),
  outbound_pay_requests: T("payment request", "payment requests", "outbound", "leads.view", { by: ["what", "total_cents"], href: (_, r) => (r.prospect_id ? `/outbound/prospects/${r.prospect_id}` : null) }),
  outbound_pages: T("page or form", "pages and forms", "outbound", "leads.view", { href: byId("/outbound/pages") }),
  outbound_posts: T("blog post", "blog posts", "outbound", "leads.view", { href: byId("/outbound/blog") }),
  outbound_sites: T("web address", "web addresses", "outbound", "leads.view", { by: ["host"], href: at("/outbound/pages"), fields: { host: F("Address") } }),
  outbound_booking_types: T("booking page", "booking pages", "outbound", "leads.view", { href: at("/outbound/bookings"), fields: { minutes: F("Length", "minutes"), seats: F("People per time"), daily_max: F("Most in a day") } }),
  outbound_products: T("product", "products", "outbound", "leads.view", { href: byId("/outbound/shop") }),
  outbound_coupons: T("coupon", "coupons", "outbound", "leads.view", { by: ["code"], href: at("/outbound/shop") }),
  outbound_shops: T("shop page", "shop pages", "outbound", "leads.view", { by: ["title"], href: at("/outbound/shop") }),
  outbound_ad_setups: T("ad results setup", "ad results setup", "outbound", "leads.view", { href: at("/outbound/ads"), fields: { months: F("Months a client counts for"), dataset: F("Meta dataset"), key_version: F("Password for Google's file") } }),
  outbound_apps: T("connected app", "connected apps", "outbound", "leads.view", { href: at("/outbound/apps") }),
  courses: T("course", "courses", "outbound", "leads.view", { href: byId("/outbound/courses") }),
  client_accounts: T("client account", "client accounts", "outbound", "leads.view", { platform: true, by: ["owner_name", "plan_name"], href: at("/outbound/clients"), fields: { plan_name: F("Plan") } }),
  client_plans: T("client plan", "client plans", "outbound", "leads.view", { platform: true, href: at("/outbound/clients") }),
  client_templates: T("account template", "account templates", "outbound", "leads.view", { platform: true, href: at("/outbound/clients") }),
  affiliates: T("affiliate", "affiliates", "outbound", "leads.view", { platform: true, href: byId("/outbound/affiliates") }),
  affiliate_programs: T("affiliate program", "affiliate programs", "outbound", "leads.view", { platform: true, by: [], href: at("/outbound/affiliates"), fields: { open: F("Open to new people", "yesno"), hold_days: F("Days before it's paid"), cookie_days: F("Days a visit counts") } }),
  affiliate_payouts: T("affiliate payout", "affiliate payouts", "outbound", "leads.view", { platform: true, by: ["cents"], href: (_, r) => (r.affiliate_id ? `/outbound/affiliates/${r.affiliate_id}` : null), fields: { cents: F("Amount", "money") } }),
};

/** What a file, a note or a signature can be attached to, and what somebody needs to be allowed to see to read about it. */
export const ATTACHED: Record<string, Permission> = {
  customer: "customers.view", lead: "leads.view", job: "jobs.view", estimate: "estimates.view", invoice: "invoices.view", expense: "expenses.view", social: "marketing.view", light_mockup: "estimates.view",
  agreement: "service_plans.view", service_plan: "service_plans.view", staff_agreement: "team.manage", prospect: "leads.view", outbound_link: "leads.view", outbound_proposal: "leads.view",
};

/** Downloads, which aren't rows of a table. The key is what's saved as entity_type next to the action "export". */
export const EXPORTS = {
  customers: { one: "customer", many: "customers", group: "customers", needs: "customers.view" },
  leads: { one: "lead", many: "leads", group: "customers", needs: "leads.view" },
  outbound_prospects: { one: "prospect", many: "prospects", group: "outbound", needs: "leads.view" },
  affiliate_payouts: { one: "affiliate payout", many: "affiliate payouts", group: "outbound", needs: "leads.view", platform: true },
  report: { one: "the report", many: "the report", group: "money", needs: "reports.view" },
  journal: { one: "bookkeeping entry", many: "bookkeeping entries", group: "money", needs: "accounting.view" },
  t4: { one: "T4 totals", many: "T4 totals", group: "pay", needs: "payroll.view" },
} as const satisfies Record<string, { one: string; many: string; group: HistoryGroup; needs: Permission; platform?: boolean }>;
export type ExportKey = keyof typeof EXPORTS;

export const ACTIONS = { added: "Added", changed: "Changed", deleted: "Deleted or archived", exported: "Downloaded" } as const;
export type HistoryAction = keyof typeof ACTIONS;

const isObject = (v: unknown): v is Row => !!v && typeof v === "object" && !Array.isArray(v);
const same = (a: unknown, b: unknown) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
const marked = (v: unknown) => isObject(v) && (v.hidden === true || "print" in v);

export type Verb = "added" | "changed" | "deleted" | "restored" | "archived" | "merged" | "removed" | "downloaded";

/** What happened, said the way a person would: setting a "deleted" date is deleting, not changing. */
export function verbOf(action: string, before: Row | null, after: Row | null): Verb {
  if (action === "export") return "downloaded";
  if (action === "insert") return "added";
  if (action === "delete") return "deleted";
  const became = (k: string) => !before?.[k] && !!after?.[k];
  const undone = (k: string) => !!before?.[k] && !after?.[k];
  if (became("merged_into_id")) return "merged";
  if (became("deleted_at")) return "deleted";
  if (became("archived_at") || became("archived")) return "archived";
  if (became("revoked_at") || became("deactivated_at")) return "removed";
  if (undone("deleted_at") || undone("archived_at") || undone("archived") || undone("deactivated_at") || undone("merged_into_id")) return "restored";
  return "changed";
}

export type Names = Map<string, string>;
export type Told = { tz: string; currency: string; names: Names };

const human = (k: string) => {
  const s = k.replace(/_(id|at|cents|bps|on)$/, "").replace(/([a-z])([A-Z])/g, "$1 $2").replaceAll("_", " ").toLowerCase().trim();
  return s.charAt(0).toUpperCase() + s.slice(1);
};
const SHOUT: Record<string, string> = { sms: "Text", quo: "Quo", stripe: "Stripe", google: "Google", etransfer: "e-Transfer", e_transfer: "e-Transfer", resend: "Resend", cloudflare: "Cloudflare" };
export const choice = (v: string) => SHOUT[v] ?? (/^[a-z0-9_-]+$/.test(v) ? human(v.replaceAll("-", "_")) : v);

const PERMISSION_LABEL = new Map<string, string>(Object.entries(PERMISSION_GROUPS).flatMap(([g, d]) => Object.entries(d.perms).map(([p, label]) => [`${g}.${p}`, label as string] as const)));

const cut = (s: string) => (s.length > 120 ? `${s.slice(0, 117).trimEnd()}…` : s);

function show(as: As, v: unknown, t: Told, currency: string): string | null {
  if (v === null || v === undefined || v === "") return null;
  if (typeof as === "object") return typeof v === "string" ? (t.names.get(v) ?? (as.ref === "user" ? "somebody who left" : "one that was deleted")) : null;
  switch (as) {
    case "money": return formatMoney(Number(v), currency);
    case "bps": return `${Number(v) / 100}%`;
    case "percent": return `${Number(v)}%`;
    case "minutes": return `${Number(v)} min`;
    case "phone": return formatPhone(cut(String(v))) || null;
    case "yesno": return v ? "Yes" : "No";
    case "date": return /^\d{4}-\d{2}-\d{2}/.test(String(v)) ? formatInTz(`${String(v).slice(0, 10)}T12:00:00Z`, "UTC", "MMM d, yyyy") : null;
    case "time": { const d = new Date(String(v)); return Number.isNaN(d.getTime()) ? null : formatInTz(d, t.tz, "MMM d, yyyy, h:mm a"); }
    case "choice": return cut(choice(String(v)));
    case "list": return Array.isArray(v) ? cut(v.map(String).join(", ")) || null : null;
    case "permissions": return null;
    default: return typeof v === "object" ? null : cut(String(v));
  }
}

const fieldOf = (table: string, k: string): Field | undefined => {
  const t = Object.hasOwn(THINGS, table) ? THINGS[table] : undefined;
  if (t?.fields && Object.hasOwn(t.fields, k)) return t.fields[k];
  return Object.hasOwn(COMMON, k) ? COMMON[k] : undefined;
};

/** Every id a row points at that the page wants a name for. */
export function idsToName(table: string, before: Row | null, after: Row | null): { ref: RefTo; id: string }[] {
  const out: { ref: RefTo; id: string }[] = [];
  for (const row of [before, after]) for (const [k, v] of Object.entries(row ?? {})) {
    const f = fieldOf(table, k);
    if (f && typeof f.as === "object" && typeof v === "string") out.push({ ref: f.as.ref, id: v });
  }
  return out;
}

/** Which one it was: "Jane Smith", "1042", "$250.00, Jane Smith". Empty when the kind says it all. */
export function nameOf(table: string, row: Row | null, t: Told): string {
  if (!row) return "";
  const currency = typeof row.currency === "string" ? row.currency : t.currency;
  const thing = Object.hasOwn(THINGS, table) ? THINGS[table] : undefined;
  const get = (k: string) => (row[k] === null || row[k] === undefined || row[k] === "" || marked(row[k]) ? null : show(fieldOf(table, k)?.as ?? "text", row[k], t, currency));
  if (thing?.by) return thing.by.map(get).filter(Boolean).join(", ");
  return get("display_name") ?? get("name") ?? get("title") ?? get("company") ?? get("label") ?? get("email") ?? "";
}

export type Line = { label: string; from?: string | null; to?: string | null; note?: string };

/** What changed, one line per thing, with the old and the new value where that column may show them. */
export function linesOf(table: string, action: string, before: Row | null, after: Row | null, t: Told): Line[] {
  if (action !== "update" || !before || !after) return [];
  const currency = String(after.currency ?? before.currency ?? t.currency);
  const out: Line[] = [];
  const said = new Set<string>();
  const only = (label: string) => {
    if (said.has(label)) return;
    said.add(label);
    out.push({ label });
  };
  for (const k of Object.keys({ ...before, ...after })) {
    const b = before[k], a = after[k];
    // A hidden value looks the same on both sides, and it's only kept at all when it changed.
    if (SKIP.has(k) || (same(b, a) && !marked(a)) || (marked(a) && !marked(b) && b === undefined)) continue;
    const f = fieldOf(table, k);
    if (table === "organizations" && k === "settings" && isObject(a) && !marked(a)) {
      for (const s of Object.keys({ ...(isObject(b) ? b : {}), ...a })) {
        if (isObject(b) && same(b[s], a[s])) continue;
        const label = Object.hasOwn(SETTING, s) ? SETTING[s] : human(s.replace(/Cents$/, ""));
        if (label) only(label);
      }
      continue;
    }
    if (!f || marked(a) || marked(b)) {
      only(f?.label ?? (Object.hasOwn(NAMED, k) ? NAMED[k] : human(k)));
      continue;
    }
    if (f.as === "list" || f.as === "permissions") {
      const word = (x: unknown) => (f.as === "permissions" ? (x === "*" ? "Everything" : PERMISSION_LABEL.get(String(x)) ?? String(x)) : String(x));
      const was = Array.isArray(b) ? b.map(String) : [], is = Array.isArray(a) ? a.map(String) : [];
      const plus = is.filter((x) => !was.includes(x)).map(word), minus = was.filter((x) => !is.includes(x)).map(word);
      if (plus.length || minus.length) out.push({ label: f.label, note: [plus.length && `added ${plus.join(", ")}`, minus.length && `removed ${minus.join(", ")}`].filter(Boolean).join("; ") });
      continue;
    }
    if (said.has(f.label)) continue;
    said.add(f.label);
    out.push({ label: f.label, from: show(f.as, b, t, currency), to: show(f.as, a, t, currency) });
  }
  // "Status from Draft to Void" says it: the moment it was voided is the moment of the entry.
  if (said.has("Status")) for (let i = out.length - 1; i >= 0; i--) if (!out[i].from && !out[i].note && STAMPS.has(out[i].label)) out.splice(i, 1);
  // "Name" already says it when the first and last name moved with it.
  return out.some((l) => l.label === "Name") ? out.filter((l) => l.label !== "First name" && l.label !== "Last name") : out;
}
