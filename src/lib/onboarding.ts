import type { ServiceTrade } from "./industries";

/** Answers from the sign-up questions. They shape the starting price book and the first-week checklist. */

export const GOALS = [
  { key: "paid", label: "Getting paid", description: "Invoices that go out the same day and card payments." },
  { key: "schedule", label: "Scheduling", description: "One calendar for every job and every crew." },
  { key: "quotes", label: "Winning more work", description: "Quotes that look sharp and get answered." },
  { key: "doors", label: "Door knocking", description: "A map of every door your team knocks." },
] as const;
export type Goal = (typeof GOALS)[number]["key"];

export const TEAM_SIZES = [
  { key: "solo", label: "Just me" },
  { key: "small", label: "2 to 5 people" },
  { key: "medium", label: "6 to 15 people" },
  { key: "large", label: "More than 15" },
] as const;
export type TeamSize = (typeof TEAM_SIZES)[number]["key"];

/** Services offered at sign-up, grouped by trade. The ones marked common are ticked to start with. */
export const TRADE_SERVICES = {
  exterior_cleaning: ["Window Cleaning", "Pressure Washing", "Gutter Cleaning", "Soft Wash", "House Washing", "Roof Cleaning", "Solar Panel Cleaning"],
  holiday_lighting: ["Christmas Lights", "Christmas Light Takedown", "Permanent Lighting Install", "Lighting Service Call"],
  bin_cleaning: ["Bin Cleaning", "Extra Bin", "Bin Pad Cleaning"],
  car_detailing: ["Full Detail", "Interior Detail", "Exterior Detail", "Maintenance Wash", "Ceramic Coating"],
  snow_clearing: ["Walkway Snow Clearing", "Steps & Porch Clearing", "Salt / Ice Melt", "Seasonal Walkway Contract"],
} as const satisfies Record<ServiceTrade, readonly string[]>;

export const COMMON_SERVICES: Record<ServiceTrade, readonly string[]> = {
  exterior_cleaning: ["Window Cleaning", "Pressure Washing", "Gutter Cleaning", "Soft Wash"],
  holiday_lighting: ["Christmas Lights", "Christmas Light Takedown"],
  bin_cleaning: ["Bin Cleaning", "Extra Bin"],
  car_detailing: ["Full Detail", "Interior Detail", "Exterior Detail"],
  snow_clearing: ["Walkway Snow Clearing", "Salt / Ice Melt"],
};

export const SERVICE_CHOICES = Object.values(TRADE_SERVICES).flat() as [(typeof TRADE_SERVICES)[ServiceTrade][number], ...(typeof TRADE_SERVICES)[ServiceTrade][number][]];
export type ServiceChoice = (typeof SERVICE_CHOICES)[number];
/** What a business gets when nothing is picked (businesses from before trades). */
export const DEFAULT_SERVICES = COMMON_SERVICES.exterior_cleaning;

/** The trade a sign-up service belongs to. */
export const tradeOfService = (name: string): ServiceTrade | undefined =>
  (Object.keys(TRADE_SERVICES) as ServiceTrade[]).find((t) => (TRADE_SERVICES[t] as readonly string[]).includes(name));

/** The one extra question each trade asks at sign-up. Answers are saved in settings.trades. */
export const TRADE_QUESTIONS = {
  holiday_lighting: { key: "lightingMode", label: "Which lights do you sell?", options: [["seasonal", "Seasonal (install and take down)"], ["permanent", "Permanent lights"], ["both", "Both"]] },
  bin_cleaning: { key: "binArea", label: "Which town or area do you serve?", hint: "You can import its garbage pickup schedule after sign-up." },
  car_detailing: { key: "detailingMode", label: "Where do you detail?", options: [["mobile", "Mobile (at the customer's)"], ["shop", "At my shop"], ["both", "Both"]] },
} as const;

export type TradeAnswers = { lightingMode?: "seasonal" | "permanent" | "both"; binArea?: string; detailingMode?: "mobile" | "shop" | "both" };

export const isGoal = (v: unknown): v is Goal => GOALS.some((g) => g.key === v);
export const isTeamSize = (v: unknown): v is TeamSize => TEAM_SIZES.some((t) => t.key === v);

export type SetupFacts = {
  pricedServices: number;
  customers: number;
  quotesSent: number;
  jobs: number;
  invoices: number;
  cardPayments: boolean;
  teammates: number; // members beyond the owner, plus open invitations
  doors: number;
  /** Trade-specific progress; missing counts as not done. */
  lightingPriced?: boolean;
  measurements?: number;
  pickupZones?: number;
  vehiclePriced?: boolean;
};

type StepKey = "prices" | "customer" | "quote" | "job" | "invoice" | "cards" | "team" | "door" | "lighting_prices" | "measure" | "pickup" | "vehicle_prices";
export type FirstWeekStep = { key: StepKey; title: string; why: string; action: string; href: string; done: boolean };

const STEPS: Record<StepKey, (f: SetupFacts) => Omit<FirstWeekStep, "key">> = {
  prices: (f) => ({ title: "Set your prices", why: "Quotes and invoices fill themselves in from your price book.", action: "Open price book", href: "/settings/pricebook", done: f.pricedServices > 0 }),
  customer: (f) => ({ title: "Add your first customer", why: "Start with someone you're working for this week.", action: "Add customer", href: "/customers?new=1", done: f.customers > 0 }),
  quote: (f) => ({ title: "Send a quote", why: "Customers approve it from their phone, and it turns into a job.", action: "New quote", href: "/estimates/new", done: f.quotesSent > 0 }),
  job: (f) => ({ title: "Book a job", why: "It lands on the calendar and your crew's day.", action: "New job", href: "/jobs/new", done: f.jobs > 0 }),
  invoice: (f) => ({ title: "Send an invoice", why: "Customers pay from the email. You see it the moment they do.", action: "Open invoices", href: "/invoices", done: f.invoices > 0 }),
  cards: (f) => ({ title: "Take card payments", why: "Connect a payout account so invoices have a Pay button.", action: "Connect payments", href: "/settings/billing", done: f.cardPayments }),
  team: (f) => ({ title: "Invite your crew", why: "They see their own jobs and clock in from their phones.", action: "Invite", href: "/team?invite=1", done: f.teammates > 0 }),
  door: (f) => ({ title: "Log your first door", why: "Tap a house on the map and pick what happened.", action: "Open the map", href: "/canvassing", done: f.doors > 0 }),
  lighting_prices: (f) => ({ title: "Set your price per foot", why: "Map measurements turn into a priced quote by themselves.", action: "Lighting prices", href: "/lighting/settings", done: !!f.lightingPriced }),
  measure: (f) => ({ title: "Measure your first house", why: "Trace the roofline on the satellite map and get the footage.", action: "Measure a house", href: "/lighting/measure/new", done: (f.measurements ?? 0) > 0 }),
  pickup: (f) => ({ title: "Import your area's pickup schedule", why: "Every customer gets their garbage day, and cleans land the same day.", action: "Pickup schedule", href: "/bins/schedule", done: (f.pickupZones ?? 0) > 0 }),
  vehicle_prices: (f) => ({ title: "Set prices by vehicle size", why: "Cars, SUVs, trucks and vans each get their own price.", action: "Vehicle prices", href: "/detailing/pricing", done: !!f.vehiclePriced }),
};

/** Steps each trade adds to the front of the first week. */
const TRADE_STEPS: Partial<Record<ServiceTrade, StepKey[]>> = {
  holiday_lighting: ["lighting_prices", "measure"],
  bin_cleaning: ["pickup"],
  car_detailing: ["vehicle_prices"],
};

const ORDER: Record<Goal | "default", StepKey[]> = {
  paid: ["prices", "customer", "invoice", "cards", "team"],
  schedule: ["customer", "job", "team", "prices", "invoice"],
  quotes: ["prices", "customer", "quote", "cards", "team"],
  doors: ["door", "customer", "quote", "team", "prices"],
  default: ["prices", "customer", "quote", "job", "invoice"],
};

/** Five steps at most, in the order that gets them to what they signed up for. Solo owners skip the invite. Trades put their own first steps in front. */
export function firstWeekSteps(goal: Goal | undefined, teamSize: TeamSize | undefined, facts: SetupFacts, trades: readonly string[] = []): FirstWeekStep[] {
  const front = trades.flatMap((t) => TRADE_STEPS[t as ServiceTrade] ?? []);
  let keys = [...new Set([...front, ...ORDER[goal ?? "default"]])];
  if (teamSize === "solo") keys = keys.filter((k) => k !== "team");
  keys = keys.slice(0, 5);
  return keys.map((key) => ({ key, ...STEPS[key](facts) }));
}
