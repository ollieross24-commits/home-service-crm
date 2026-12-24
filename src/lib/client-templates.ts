import type { Flow } from "./automation-flow";

/** What an account template holds. Everything is matched by name, so it can be loaded into any business. */
export type TemplateData = {
  v: 1;
  services: { category: string | null; name: string; description: string | null; unit: string; priceCents: number; minutes: number; color: string | null; taxable: boolean }[];
  checklists: { name: string; items: string[]; service: string | null }[];
  indicators: { name: string; color: string }[];
  stages: { name: string; kind: "open" | "won" | "lost"; color: string }[];
  sources: { key: string; name: string }[];
  fields: { entity: "customer" | "lead" | "job"; key: string; label: string; type: string; options: string[]; required: boolean }[];
  replies: { name: string; body: string }[];
  agreements: { name: string; body: string; kind: string | null; isDefault: boolean }[];
  plans: Record<string, unknown>[];
  forms: { name: string; fields: unknown[]; settings: Record<string, unknown> }[];
  automations: { recipe: string; name: string; offsetMinutes: number; channel: string; sms: string | null; emailSubject: string | null; email: string | null; audience: unknown; flow: Flow | null }[];
  hours: unknown;
  settings: Record<string, unknown>;
};

const COUNTS: [keyof TemplateData, string, string][] = [
  ["services", "service", "services"],
  ["automations", "automation", "automations"],
  ["forms", "form", "forms"],
  ["replies", "saved reply", "saved replies"],
  ["fields", "own field", "own fields"],
  ["checklists", "checklist", "checklists"],
  ["agreements", "agreement", "agreements"],
  ["plans", "service plan", "service plans"],
];

/** "12 services, 4 automations, 2 forms" */
export function describeTemplate(d: TemplateData) {
  const parts = COUNTS.map(([k, one, many]) => [(d[k] as unknown[]).length, one, many] as const).filter(([n]) => n > 0);
  return parts.map(([n, one, many]) => `${n} ${n === 1 ? one : many}`).join(", ") || "Business hours and settings only";
}

export type ClientState = "setup" | "trial" | "paying" | "past_due" | "ended" | "free" | "paused";

export const CLIENT_STATE: Record<ClientState, { label: string; tone: "neutral" | "primary" | "success" | "warning" | "danger" }> = {
  setup: { label: "Not joined yet", tone: "neutral" },
  trial: { label: "Free trial", tone: "primary" },
  paying: { label: "Paying", tone: "success" },
  past_due: { label: "Payment failed", tone: "warning" },
  ended: { label: "Ended", tone: "neutral" },
  free: { label: "Free", tone: "neutral" },
  paused: { label: "Paused", tone: "danger" },
};

/** Where a client stands, from their subscription and whether their owner has signed in. */
export function clientState(c: { status: string; suspended: boolean; started: boolean; trialEndsAt: Date | null }, now = new Date()): ClientState {
  if (c.suspended) return "paused";
  if (c.status === "active") return "paying";
  if (c.status === "past_due") return "past_due";
  if (c.status === "comped" || c.status === "exempt") return "free";
  if (!c.started) return "setup";
  if (c.status === "trialing" && (!c.trialEndsAt || c.trialEndsAt > now)) return "trial";
  return "ended";
}
