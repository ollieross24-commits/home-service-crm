import type { Permission } from "@/server/auth/permissions";
import type { IndustryGate } from "@/lib/industries";

export type NavItem = {
  key: string;
  label: string;
  href: string;
  icon: string;
  /** Show the item if the user has any of these permissions. */
  anyOf: Permission[];
  /** Roadmap phase in which the module ships. Items whose phase isn't built yet show a "Planned" page. */
  phase: number;
  description: string;
  /** Only shown to businesses that run this trade ("service" = any trade that runs on jobs). */
  industry?: IndustryGate;
  /** Only for people whose role is Technician or Sales rep (My day). */
  fieldRoles?: boolean;
  /** Only in a client account whose agency has courses to show. */
  training?: boolean;
  /** Heading the page sits under in a long menu. Pages of one section stand together in the list. */
  section?: string;
};

export type NavGroup = {
  key: string;
  label: string;
  items: NavItem[];
  /** Shown as plain links in the top menu instead of a dropdown. */
  pinned?: boolean;
  /** Settings pages listed in the dropdown's "Set up" column. */
  setup?: { label: string; href: string; anyOf: Permission[] }[];
};

// Which phases are live. Update as modules ship.
export const LIVE_MODULES = new Set<string>(["dashboard", "social", "team", "settings", "calendar", "leads", "customers", "estimates", "jobs", "field", "invoices", "payments", "gift-certificates", "expenses", "profit", "reports", "service-plans", "time", "availability", "team-chat", "payroll", "inbox", "automations", "marketing", "canvassing", "vending", "vending-machines", "vending-locations", "vending-products", "vending-routes", "vending-payouts", "vending-profit", "lighting", "lighting-installs", "bins", "detailing", "snow", "outbound", "outbound-dialer", "outbound-prospects", "outbound-pipeline", "outbound-messages", "outbound-workflows", "outbound-pages", "outbound-apps", "outbound-proposals", "outbound-reports", "outbound-bookings", "outbound-scripts", "outbound-clients", "outbound-affiliates", "outbound-courses", "training", "reviews"]);

export const NAV: NavGroup[] = [
  {
    key: "overview",
    label: "Overview",
    pinned: true,
    items: [
      { key: "field", label: "My day", href: "/field", icon: "Sun", anyOf: ["jobs.update_status", "jobs.view_assigned"], fieldRoles: true, phase: 2, industry: "service", description: "Your jobs today: call, text, get directions, update the status." },
      { key: "dashboard", label: "Dashboard", href: "/dashboard", icon: "LayoutDashboard", anyOf: ["dashboard.view"], phase: 2, industry: "service", description: "Today's jobs, money and anything waiting on you." },
      { key: "calendar", label: "Schedule", href: "/calendar", icon: "CalendarDays", anyOf: ["calendar.view"], phase: 2, industry: "service", description: "Drag jobs onto days and crews." },
      { key: "inbox", label: "Inbox", href: "/inbox", icon: "Inbox", anyOf: ["inbox.view"], phase: 6, description: "Customer texts and team chat." },
      { key: "training", label: "Training", href: "/training", icon: "GraduationCap", anyOf: ["dashboard.view", "calendar.view", "jobs.view_assigned", "inbox.view", "vending.view"], training: true, phase: 12, description: "Courses from the people who set up your account." },
    ],
  },
  {
    key: "sales",
    label: "Sales",
    items: [
      { key: "leads", label: "Leads", href: "/leads", icon: "Magnet", anyOf: ["leads.view"], phase: 2, description: "Everyone who might hire you, from first contact to won." },
      { key: "customers", label: "Customers", href: "/customers", icon: "Users", anyOf: ["customers.view", "customers.view_assigned"], phase: 2, description: "Contacts, properties and full history." },
      { key: "estimates", label: "Estimates", href: "/estimates", icon: "FileText", anyOf: ["estimates.view"], phase: 2, industry: "service", description: "Quotes customers accept and sign online." },
      { key: "canvassing", label: "Canvassing", href: "/canvassing", icon: "MapPinned", anyOf: ["canvassing.view"], phase: 7, description: "Door-to-door map, pins and territories." },
    ],
    setup: [
      { label: "Price book", href: "/settings/pricebook", anyOf: ["settings.manage"] },
      { label: "Customer agreements", href: "/settings/agreements", anyOf: ["settings.manage"] },
    ],
  },
  {
    key: "outbound",
    label: "Outbound",
    items: [
      { key: "outbound", label: "Outbound home", href: "/outbound", icon: "PhoneCall", anyOf: ["leads.view"], phase: 12, industry: "agency", section: "Calling", description: "Today's calls, callbacks due and what the pipeline is worth." },
      { key: "outbound-dialer", label: "Dialer", href: "/outbound/dialer", icon: "PhoneForwarded", anyOf: ["leads.edit"], phase: 12, industry: "agency", section: "Calling", description: "Power-dial your list: next prospect, script, outcome, repeat." },
      { key: "outbound-prospects", label: "Prospects", href: "/outbound/prospects", icon: "ContactRound", anyOf: ["leads.view"], phase: 12, industry: "agency", section: "Calling", description: "Every business you're calling, with CSV import and call lists." },
      { key: "outbound-scripts", label: "Scripts", href: "/outbound/scripts", icon: "ScrollText", anyOf: ["leads.view"], phase: 12, industry: "agency", section: "Calling", description: "Call openers, voicemails, objection answers and saved messages." },
      { key: "outbound-pipeline", label: "Pipeline", href: "/outbound/pipeline", icon: "KanbanSquare", anyOf: ["leads.view"], phase: 12, industry: "agency", section: "Deals", description: "Deals from first call to signed, with setup fee and monthly value." },
      { key: "outbound-bookings", label: "Meetings", href: "/outbound/bookings", icon: "CalendarCheck2", anyOf: ["leads.view"], phase: 12, industry: "agency", section: "Deals", description: "Booking pages, meetings coming up, and who showed up." },
      { key: "outbound-proposals", label: "Proposals", href: "/outbound/proposals", icon: "FileSignature", anyOf: ["leads.view"], phase: 12, industry: "agency", section: "Deals", description: "Prices prospects can read and sign on their phone." },
      { key: "outbound-reports", label: "Outbound reports", href: "/outbound/reports", icon: "BarChart3", anyOf: ["leads.view"], phase: 12, industry: "agency", section: "Deals", description: "What's working: calls, meetings, where clients come from, and who brings them in." },
      { key: "outbound-messages", label: "Messages", href: "/outbound/messages", icon: "Send", anyOf: ["leads.view"], phase: 12, industry: "agency", section: "Marketing", description: "Emails and texts to many prospects, who opened and tapped, and your trigger links." },
      { key: "outbound-workflows", label: "Workflows", href: "/outbound/workflows", icon: "Workflow", anyOf: ["leads.view"], phase: 12, industry: "agency", section: "Marketing", description: "Follow-ups that run by themselves when something happens with a prospect." },
      { key: "outbound-pages", label: "Pages and forms", href: "/outbound/pages", icon: "PanelsTopLeft", anyOf: ["leads.view"], phase: 12, industry: "agency", section: "Marketing", description: "Landing pages and forms that turn a visitor into a prospect." },
      { key: "outbound-blog", label: "Blog", href: "/outbound/blog", icon: "Newspaper", anyOf: ["leads.view"], phase: 12, industry: "agency", section: "Marketing", description: "Posts that answer what prospects ask Google, with a form or a booking button after each one." },
      { key: "outbound-apps", label: "Connected apps", href: "/outbound/apps", icon: "Plug", anyOf: ["leads.view"], phase: 12, industry: "agency", section: "Marketing", description: "Bring people in from ads and other sites, and send them on, through Make or Zapier." },
      { key: "outbound-clients", label: "Clients", href: "/outbound/clients", icon: "Building2", anyOf: ["settings.billing"], phase: 12, industry: "agency", section: "Clients", description: "Sell Squall to clients on your own plans, with an account set up for each one." },
      { key: "outbound-courses", label: "Courses", href: "/outbound/courses", icon: "GraduationCap", anyOf: ["leads.view"], phase: 12, industry: "agency", section: "Clients", description: "Lessons for your clients and leads, and how far each person got." },
      { key: "outbound-shop", label: "Shop", href: "/outbound/shop", icon: "ShoppingBag", anyOf: ["leads.view"], phase: 12, industry: "agency", section: "Clients", description: "Sell setups, checklists and courses by card, from a shop page or a landing page." },
      { key: "outbound-affiliates", label: "Affiliates", href: "/outbound/affiliates", icon: "HeartHandshake", anyOf: ["settings.billing"], phase: 12, industry: "agency", section: "Clients", description: "People who send you clients for a commission, and what you owe them." },
    ],
  },
  {
    key: "work",
    label: "Work",
    items: [
      { key: "jobs", label: "Jobs", href: "/jobs", icon: "Briefcase", anyOf: ["jobs.view", "jobs.view_assigned"], phase: 2, industry: "service", description: "Past due, unassigned and coming up." },
      { key: "service-plans", label: "Service plans", href: "/service-plans", icon: "Repeat", anyOf: ["service_plans.view"], phase: 4, industry: "service", description: "Recurring work customers sign up for." },
      { key: "team", label: "Team", href: "/team", icon: "UsersRound", anyOf: ["team.view", "team.time_clock"], phase: 1, description: "People, roles, onboarding and the leaderboard." },
      { key: "team-chat", label: "Team chat", href: "/inbox/team", icon: "MessagesSquare", anyOf: ["inbox.team_chat"], phase: 6, description: "Group chat and direct messages with the crew." },
      { key: "availability", label: "Availability", href: "/availability", icon: "CalendarCheck2", anyOf: ["team.time_clock", "team.view"], phase: 5, description: "Days people can work, and who's free this week." },
      { key: "time", label: "Time clock", href: "/time", icon: "Timer", anyOf: ["team.time_clock", "team.manage_time"], phase: 5, description: "Clock-ins, breaks and timesheets." },
      { key: "payroll", label: "Payroll", href: "/payroll", icon: "Wallet", anyOf: ["payroll.view", "payroll.view_own"], phase: 5, description: "Pay runs, deductions and pay stubs." },
    ],
    setup: [
      { label: "Roles & permissions", href: "/team?tab=roles", anyOf: ["team.manage_roles"] },
      { label: "Business hours", href: "/settings/hours", anyOf: ["settings.manage"] },
    ],
  },
  {
    key: "lighting",
    label: "Lighting",
    items: [
      { key: "lighting", label: "Measurements", href: "/lighting", icon: "Ruler", anyOf: ["estimates.view"], phase: 11, industry: "holiday_lighting", description: "Measure rooflines on the satellite map and turn the footage into a quote." },
      { key: "lighting-installs", label: "Installs & takedowns", href: "/lighting/installs", icon: "CalendarDays", anyOf: ["jobs.view"], phase: 11, industry: "holiday_lighting", description: "Every house with lights up, its takedown job, where the lights are stored and permanent warranties." },
    ],
    setup: [{ label: "Lighting prices", href: "/lighting/settings", anyOf: ["settings.manage"] }],
  },
  {
    key: "bins",
    label: "Bins",
    items: [
      { key: "bins", label: "Pickup schedule", href: "/bins/schedule", icon: "Trash2", anyOf: ["calendar.view"], phase: 11, industry: "bin_cleaning", description: "Garbage days for your areas and whose bins are due for a clean." },
    ],
  },
  {
    key: "snow",
    label: "Snow",
    items: [
      { key: "snow", label: "Snow board", href: "/snow", icon: "Snowflake", anyOf: ["jobs.view"], phase: 11, industry: "snow_clearing", description: "Your walkway clients, one-tap storm runs in route order, cleared photos and invoices." },
    ],
  },
  {
    key: "detailing",
    label: "Detailing",
    items: [
      { key: "detailing", label: "Vehicles", href: "/detailing", icon: "Car", anyOf: ["customers.view"], phase: 11, industry: "car_detailing", description: "Customers' vehicles, their size and a quick quote for each." },
    ],
    setup: [{ label: "Prices by vehicle size", href: "/detailing/pricing", anyOf: ["settings.manage"] }],
  },
  {
    key: "vending",
    label: "Vending",
    items: [
      { key: "vending", label: "Restock board", href: "/vending", icon: "Gauge", anyOf: ["vending.view"], phase: 10, industry: "vending", description: "Which machines need a visit, open problem reports and today's numbers." },
      { key: "vending-machines", label: "Machines", href: "/vending/machines", icon: "Box", anyOf: ["vending.view"], phase: 10, industry: "vending", description: "Every machine and kiosk with its slots, QR code, visits and sales." },
      { key: "vending-locations", label: "Locations & hosts", href: "/vending/locations", icon: "Building2", anyOf: ["vending.view"], phase: 10, industry: "vending", description: "Where machines are placed and each host's commission." },
      { key: "vending-products", label: "Products & stock", href: "/vending/products", icon: "Package", anyOf: ["vending.view"], phase: 10, industry: "vending", description: "Products, costs, prices and warehouse stock." },
      { key: "vending-routes", label: "Routes", href: "/vending/routes", icon: "Route", anyOf: ["vending.view"], phase: 10, industry: "vending", description: "Restock routes with pick lists." },
      { key: "vending-payouts", label: "Host payouts", href: "/vending/payouts", icon: "HandCoins", anyOf: ["vending.payouts"], phase: 10, industry: "vending", description: "Calculate and pay host commissions." },
      { key: "vending-profit", label: "Vending profit", href: "/vending/profit", icon: "PiggyBank", anyOf: ["vending.view"], phase: 10, industry: "vending", description: "Profit per machine and machine sales margins." },
    ],
  },
  {
    key: "money",
    label: "Money",
    items: [
      { key: "invoices", label: "Invoices", href: "/invoices", icon: "Receipt", anyOf: ["invoices.view"], phase: 3, description: "Bills, reminders and pay-online links." },
      { key: "payments", label: "Payments", href: "/payments", icon: "CreditCard", anyOf: ["payments.view"], phase: 3, description: "Card, cash and e-transfer payments." },
      { key: "gift-certificates", label: "Gift certificates", href: "/gift-certificates", icon: "Gift", anyOf: ["invoices.view"], phase: 3, description: "Numbered certificates to print or sell online. Every number is logged." },
      { key: "expenses", label: "Expenses", href: "/expenses", icon: "ShoppingBag", anyOf: ["expenses.view"], phase: 3, description: "Receipts and spending by category." },
      { key: "profit", label: "Profit", href: "/profit", icon: "TrendingUp", anyOf: ["accounting.view"], phase: 3, description: "Profit and loss, cash flow and the books." },
      { key: "reports", label: "Reports", href: "/reports", icon: "BarChart3", anyOf: ["reports.view"], phase: 3, description: "Revenue, plans, crew and lead sources." },
    ],
    setup: [
      { label: "Tax", href: "/settings/taxes", anyOf: ["settings.manage"] },
      { label: "Gift certificates", href: "/settings/gift-certificates", anyOf: ["settings.manage"] },
      { label: "Plan", href: "/settings/plan", anyOf: ["settings.billing"] },
      { label: "Card payments", href: "/settings/billing", anyOf: ["settings.billing"] },
    ],
  },
  {
    key: "growth",
    label: "Growth",
    items: [
      { key: "marketing", label: "Marketing", href: "/marketing", icon: "Megaphone", anyOf: ["marketing.view"], phase: 7, description: "Texts and emails to groups of customers." },
      { key: "social", label: "Social posts", href: "/social", icon: "CalendarHeart", anyOf: ["marketing.view"], phase: 7, description: "Plan posts for Facebook, Instagram, Google and more, with a reminder when it's time." },
      { key: "reviews", label: "Reviews", href: "/reviews", icon: "Star", anyOf: ["marketing.view"], phase: 7, description: "Ask for ratings, send happy customers to Google and fix the bad ones." },
      { key: "automations", label: "Automations", href: "/automations", icon: "Workflow", anyOf: ["automations.view"], phase: 7, industry: "service", description: "Follow-ups and reminders that send themselves." },
    ],
    setup: [
      { label: "Website forms", href: "/settings/forms", anyOf: ["settings.manage"] },
      { label: "Quote form & QR codes", href: "/settings/quote-form", anyOf: ["settings.manage"] },
    ],
  },
  {
    key: "system",
    label: "System",
    items: [
      { key: "settings", label: "Settings", href: "/settings", icon: "Settings", anyOf: ["settings.view", "settings.manage"], phase: 1, description: "Company, hours, tax, integrations." },
    ],
  },
];

/** A menu's pages under their section headings, in order. A menu without sections comes back as one, unnamed. */
export function navSections(items: NavItem[]) {
  const out: { label: string | null; items: NavItem[] }[] = [];
  for (const item of items) {
    const label = item.section ?? null;
    const section = out.find((s) => s.label === label);
    if (section) section.items.push(item);
    else out.push({ label, items: [item] });
  }
  return out;
}

export const ALL_NAV_ITEMS = NAV.flatMap((g) => g.items);

export type QuickActionDef = { label: string; href: string; anyOf: Permission[]; module: string };

export const QUICK_ACTIONS: QuickActionDef[] = [
  { label: "New job", href: "/jobs/new", anyOf: ["jobs.create"], module: "jobs" },
  { label: "New estimate", href: "/estimates/new", anyOf: ["estimates.create"], module: "estimates" },
  { label: "New service plan", href: "/service-plans/new", anyOf: ["service_plans.create"], module: "service-plans" },
  { label: "New invoice", href: "/invoices/new", anyOf: ["invoices.create"], module: "invoices" },
  { label: "New expense", href: "/expenses?new=1", anyOf: ["expenses.create"], module: "expenses" },
  { label: "New customer", href: "/customers?new=1", anyOf: ["customers.create"], module: "customers" },
  { label: "New lead", href: "/leads?new=1", anyOf: ["leads.create"], module: "leads" },
  { label: "New machine", href: "/vending/machines?new=1", anyOf: ["vending.manage"], module: "vending-machines" },
  { label: "Invite team member", href: "/team?invite=1", anyOf: ["team.manage"], module: "team" },
];
