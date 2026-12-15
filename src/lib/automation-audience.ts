import { INDUSTRIES, SERVICE_TRADES, type ServiceTrade } from "./industries";
import { tradeOfService } from "./onboarding";

/**
 * Who an automation is for: certain trades only (none picked means every trade), and within that, customers on a
 * service plan, customers who aren't, or both. Pure, so the builder, the scheduler and the tests share one meaning.
 */
export type PlanFilter = "any" | "plan" | "one_time";
export type Audience = { trades: ServiceTrade[]; plan: PlanFilter };

export const EVERYONE: Audience = { trades: [], plan: "any" };

export function normalizeAudience(raw: unknown): Audience {
  const a = (raw ?? {}) as { trades?: unknown; plan?: unknown };
  const trades = Array.isArray(a.trades) ? SERVICE_TRADES.filter((t) => (a.trades as unknown[]).includes(t)) : [];
  const plan: PlanFilter = a.plan === "plan" || a.plan === "one_time" ? a.plan : "any";
  return { trades, plan };
}

export const isEveryone = (a: Audience) => a.trades.length === 0 && a.plan === "any";

const KEYWORDS: [ServiceTrade, RegExp][] = [
  ["snow_clearing", /\b(snow|salt|ice melt|plow|shovel)/i],
  ["holiday_lighting", /\b(light|christmas|holiday|roofline)/i],
  ["bin_cleaning", /\bbins?\b/i],
  ["car_detailing", /\b(detail|ceramic|wax|vehicle|car wash)/i],
  ["exterior_cleaning", /\b(window|pressure|power wash|gutter|soft ?wash|house wash|roof|solar|siding|deck|driveway|wash)/i],
];

/** The trade a price-book line belongs to: the sign-up name if it is one, else what its words say. Undefined if neither. */
export function tradeOfName(name: string): ServiceTrade | undefined {
  const exact = tradeOfService(name);
  if (exact) return exact;
  return KEYWORDS.find(([, re]) => re.test(name))?.[0];
}

/** The service trades a business runs. A business from before trades is an exterior cleaner. */
export function tradesOf(industries: readonly string[] | undefined): ServiceTrade[] {
  const t = SERVICE_TRADES.filter((s) => (industries ?? []).includes(s));
  return t.length ? t : ["exterior_cleaning"];
}

export type AudienceFacts = { trades: ServiceTrade[]; isPlan: boolean };

/** Whether something belongs in the audience. A trade that couldn't be worked out never matches a trade that was picked. */
export function inAudience(a: Audience, f: AudienceFacts): { ok: boolean; why?: string } {
  if (a.trades.length && !f.trades.some((t) => a.trades.includes(t))) {
    return { ok: false, why: f.trades.length ? "Not one of the trades this automation is for" : "Couldn't tell which trade this is for" };
  }
  if (a.plan === "plan" && !f.isPlan) return { ok: false, why: "This automation is only for customers on a service plan" };
  if (a.plan === "one_time" && f.isPlan) return { ok: false, why: "This automation is only for customers who aren't on a service plan" };
  return { ok: true };
}

const label = (t: ServiceTrade) => INDUSTRIES.find((i) => i.key === t)?.label ?? t;

/** "Window and soft wash only, service-plan customers only" in words. */
export function audienceWords(a: Audience): string {
  const who = a.trades.length ? `${a.trades.map(label).join(", ")} only` : "Every trade";
  const plan = a.plan === "plan" ? "service-plan customers only" : a.plan === "one_time" ? "customers not on a service plan only" : "plan or not";
  return `${who}, ${plan}`;
}
