import type { Permission } from "@/server/auth/permissions";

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
  /** Only shown to businesses that run this industry. */
  industry?: "vending" | "exterior_cleaning";
};

export type NavGroup = { key: string; label: string; items: NavItem[] };

// Which phases are live. Update as modules ship.
export const LIVE_MODULES = new Set<string>(["dashboard", "team", "settings", "calendar", "leads", "customers", "estimates", "jobs", "field", "invoices", "payments", "expenses", "profit", "reports", "service-plans", "time", "payroll", "inbox", "automations", "marketing", "canvassing", "vending", "vending-machines", "vending-locations", "vending-products", "vending-routes", "vending-payouts", "vending-profit"]);

export const NAV: NavGroup[] = [
  {
    key: "overview",
    label: "Overview",
    items: [
      { key: "field", label: "My day", href: "/field", icon: "Sun", anyOf: ["jobs.update_status"], phase: 2, industry: "exterior_cleaning", description: "Your jobs today with one-tap call, text, navigate and status updates." },
      { key: "dashboard", label: "Dashboard", href: "/dashboard", icon: "LayoutDashboard", anyOf: ["dashboard.view"], phase: 2, industry: "exterior_cleaning", description: "Today at a glance: jobs, revenue, crew and what needs attention." },
      { key: "calendar", label: "Calendar", href: "/calendar", icon: "CalendarDays", anyOf: ["calendar.view"], phase: 2, industry: "exterior_cleaning", description: "Day, week, month and crew views with drag-and-drop scheduling." },
      { key: "inbox", label: "Inbox", href: "/inbox", icon: "Inbox", anyOf: ["inbox.view"], phase: 6, description: "SMS (Quo), email, calls and team chat in one place." },
    ],
  },
  {
    key: "sales",
    label: "Sales",
    items: [
      { key: "leads", label: "Leads", href: "/leads", icon: "Magnet", anyOf: ["leads.view"], phase: 2, description: "Pipeline board, table and funnel with sources and follow-ups." },
      { key: "customers", label: "Customers", href: "/customers", icon: "Users", anyOf: ["customers.view"], phase: 2, description: "Every customer's jobs, money, plans and conversations." },
      { key: "estimates", label: "Estimates", href: "/estimates", icon: "FileText", anyOf: ["estimates.view"], phase: 2, industry: "exterior_cleaning", description: "Quotes from the price book with online acceptance and signatures." },
      { key: "canvassing", label: "Canvassing", href: "/canvassing", icon: "MapPinned", anyOf: ["canvassing.view"], phase: 7, description: "Door-to-door map with pins, territories and leaderboards." },
      { key: "marketing", label: "Marketing", href: "/marketing", icon: "Megaphone", anyOf: ["marketing.view"], phase: 7, description: "Campaigns, segments, referrals, QR codes and review requests." },
    ],
  },
  {
    key: "operations",
    label: "Operations",
    items: [
      { key: "jobs", label: "Jobs", href: "/jobs", icon: "Briefcase", anyOf: ["jobs.view", "jobs.view_assigned"], phase: 2, industry: "exterior_cleaning", description: "All jobs with status, crew, checklist, photos and payment." },
      { key: "service-plans", label: "Service Plans", href: "/service-plans", icon: "Repeat", anyOf: ["service_plans.view"], phase: 4, industry: "exterior_cleaning", description: "Recurring maintenance plans, agreements, renewals and ARR." },
      { key: "team", label: "Team", href: "/team", icon: "UsersRound", anyOf: ["team.view", "team.time_clock"], phase: 1, description: "Team members, roles, invitations, availability and time clock." },
      { key: "time", label: "Time clock", href: "/time", icon: "Timer", anyOf: ["team.time_clock", "team.manage_time"], phase: 5, description: "Clock in and out, breaks and timesheets." },
      { key: "payroll", label: "Payroll", href: "/payroll", icon: "Wallet", anyOf: ["payroll.view", "payroll.view_own"], phase: 5, description: "Pay runs with CRA deductions, pay stubs and remittances." },
    ],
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
      { key: "invoices", label: "Invoices", href: "/invoices", icon: "Receipt", anyOf: ["invoices.view"], phase: 3, description: "Invoices with tax, tips, reminders and payment links." },
      { key: "payments", label: "Payments", href: "/payments", icon: "CreditCard", anyOf: ["payments.view"], phase: 3, description: "Stripe and manual payments, refunds and disputes." },
      { key: "expenses", label: "Expenses", href: "/expenses", icon: "ShoppingBag", anyOf: ["expenses.view"], phase: 3, description: "Expenses with receipts, categories and HST credits." },
      { key: "profit", label: "Profit", href: "/profit", icon: "TrendingUp", anyOf: ["accounting.view"], phase: 3, description: "Profit & loss, cash flow, HST report and bookkeeping." },
      { key: "reports", label: "Reports", href: "/reports", icon: "BarChart3", anyOf: ["reports.view"], phase: 3, description: "Revenue, plans, crew, sales and lead reports with exports." },
    ],
  },
  {
    key: "system",
    label: "System",
    items: [
      { key: "automations", label: "Automations", href: "/automations", icon: "Workflow", anyOf: ["automations.view"], phase: 7, industry: "exterior_cleaning", description: "Triggers, conditions and actions with run history." },
      { key: "settings", label: "Settings", href: "/settings", icon: "Settings", anyOf: ["settings.view", "settings.manage"], phase: 1, description: "Company, hours, holidays, taxes, integrations and audit log." },
    ],
  },
];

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
