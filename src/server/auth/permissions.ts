// Permission catalogue. Roles hold a list of these codes. "*" grants everything (owner).
// Keep codes stable: they are stored in the database.

export const PERMISSION_GROUPS = {
  dashboard: { label: "Dashboard", perms: { view: "View dashboard", financials: "See financial widgets" } },
  calendar: { label: "Calendar", perms: { view: "View calendar", schedule: "Schedule and move jobs" } },
  leads: {
    label: "Leads",
    perms: { view: "View leads", create: "Create leads", edit: "Edit leads", delete: "Delete leads", export: "Export leads", import: "Import leads" },
  },
  customers: {
    label: "Customers",
    perms: { view: "View all customers", view_assigned: "View customers on their jobs", create: "Create customers", edit: "Edit customers", delete: "Archive/delete customers", export: "Export customers", merge: "Merge duplicates" },
  },
  estimates: {
    label: "Estimates",
    perms: { view: "View estimates", create: "Create estimates", edit: "Edit estimates", delete: "Delete estimates", send: "Send estimates", approve: "Approve discounts" },
  },
  jobs: {
    label: "Jobs",
    perms: { view: "View all jobs", view_assigned: "View assigned jobs", create: "Create jobs", edit: "Edit jobs", delete: "Delete jobs", update_status: "Update job status", view_prices: "See job prices" },
  },
  service_plans: {
    label: "Service plans",
    perms: { view: "View plans", create: "Create plans", edit: "Edit plans", cancel: "Cancel plans" },
  },
  canvassing: {
    label: "Canvassing",
    perms: { view: "Use canvassing map", manage: "Manage territories & statuses", view_team_location: "See team locations" },
  },
  vending: {
    label: "Vending",
    perms: { view: "View machines & locations", manage: "Manage machines, products & locations", service: "Log restock visits & routes", payouts: "Calculate & pay host commissions", sell: "Sell machines" },
  },
  inbox: { label: "Inbox", perms: { view: "View conversations", send: "Send messages", team_chat: "Team chat" } },
  team: {
    label: "Team",
    perms: { view: "View team", manage: "Invite & edit team members", manage_roles: "Manage roles & permissions", time_clock: "Use time clock", manage_time: "Edit time entries" },
  },
  payroll: {
    label: "Payroll",
    perms: { view: "View payroll", run: "Run payroll", approve: "Approve payroll", pay: "Record payments", sensitive_view: "View SIN & TD1", view_own: "View own pay stubs" },
  },
  invoices: {
    label: "Invoices",
    perms: { view: "View invoices", create: "Create invoices", edit: "Edit invoices", send: "Send invoices", void: "Void invoices" },
  },
  payments: { label: "Payments", perms: { view: "View payments", collect: "Collect payments", refund: "Issue refunds" } },
  expenses: { label: "Expenses", perms: { view: "View expenses", create: "Add expenses", edit: "Edit expenses", delete: "Delete expenses" } },
  accounting: { label: "Bookkeeping", perms: { view: "View books & profit", manage: "Manage accounts & reconcile" } },
  reports: { label: "Reports", perms: { view: "View reports", export: "Export reports" } },
  marketing: { label: "Marketing", perms: { view: "View campaigns", manage: "Create campaigns", send: "Send campaigns" } },
  automations: { label: "Automations", perms: { view: "View automations", manage: "Manage automations" } },
  settings: { label: "Settings", perms: { view: "View settings", manage: "Manage company settings", integrations: "Manage integrations", billing: "Manage payment setup" } },
  audit: { label: "Change history", perms: { view: "See who changed what" } },
  api: { label: "API", perms: { manage: "Manage API keys" } },
} as const;

type Groups = typeof PERMISSION_GROUPS;
export type Permission = {
  [G in keyof Groups]: `${G & string}.${keyof Groups[G]["perms"] & string}`;
}[keyof Groups];

export const ALL_PERMISSIONS: Permission[] = Object.entries(PERMISSION_GROUPS).flatMap(([g, def]) =>
  Object.keys(def.perms).map((p) => `${g}.${p}` as Permission),
);

export function isPermission(v: string): v is Permission {
  return (ALL_PERMISSIONS as string[]).includes(v);
}

/** Everyday field permissions anyone who can invite may hand out, even if they don't hold them all themselves. */
const FIELD_PERMISSIONS = () => new Set([...SYSTEM_ROLES.technician.permissions, ...SYSTEM_ROLES.sales.permissions]);

/** The permissions in `wanted` that someone holding `granted` isn't allowed to give out: ones above their own access. */
export function beyondOwnAccess(granted: readonly string[], wanted: readonly string[]): string[] {
  if (granted.includes("*")) return [];
  const field = FIELD_PERMISSIONS();
  return wanted.filter((p) => !granted.includes(p) && !field.has(p));
}

export function hasPermission(granted: readonly string[], perm: Permission): boolean {
  return granted.includes("*") || granted.includes(perm);
}

const all = (...groups: (keyof Groups)[]) => ALL_PERMISSIONS.filter((p) => groups.includes(p.split(".")[0] as keyof Groups));

export type SystemRoleKey = "owner" | "admin" | "office" | "technician" | "sales";

export const SYSTEM_ROLES: Record<SystemRoleKey, { name: string; description: string; permissions: string[] }> = {
  owner: { name: "Owner", description: "Full access, including ownership and payment setup.", permissions: ["*"] },
  admin: {
    name: "Admin",
    description: "Everything except API keys and payment setup.",
    permissions: ALL_PERMISSIONS.filter((p) => p !== "settings.billing" && p !== "api.manage"),
  },
  office: {
    name: "Office",
    description: "Runs the schedule, customers, estimates, invoices and inbox.",
    permissions: [
      ...all("dashboard", "calendar", "leads", "customers", "estimates", "jobs", "service_plans", "inbox", "invoices", "expenses"),
      "payments.view",
      "payments.collect",
      "team.view",
      "team.time_clock",
      "reports.view",
      "canvassing.view",
      "marketing.view",
      "automations.view",
      "settings.view",
      "payroll.view_own",
      "vending.view",
      "vending.manage",
      "vending.service",
    ].filter((p) => p !== "dashboard.financials" && p !== "invoices.void" && p !== "customers.delete"),
  },
  technician: {
    name: "Technician",
    description: "Field crew: assigned jobs, photos, checklists, time clock.",
    permissions: [
      "calendar.view",
      "jobs.view_assigned",
      "jobs.update_status",
      "customers.view",
      "inbox.view",
      "inbox.send",
      "inbox.team_chat",
      "team.time_clock",
      "payroll.view_own",
      "payments.collect",
      "vending.view",
      "vending.service",
    ],
  },
  sales: {
    name: "Sales rep",
    description: "Door-to-door and leads: canvassing, leads, estimates.",
    permissions: [
      "dashboard.view",
      "calendar.view",
      "leads.view",
      "leads.create",
      "leads.edit",
      "customers.view",
      "customers.create",
      "customers.edit",
      "estimates.view",
      "estimates.create",
      "estimates.edit",
      "estimates.send",
      "jobs.view_assigned",
      "jobs.create",
      "jobs.view_prices",
      "canvassing.view",
      "vending.view",
      "inbox.view",
      "inbox.send",
      "inbox.team_chat",
      "team.time_clock",
      "payroll.view_own",
      "payments.collect",
    ],
  },
};
