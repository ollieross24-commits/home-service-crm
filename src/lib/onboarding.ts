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

/** Services offered at sign-up. The first four are what a new business gets when nothing is picked. */
export const SERVICE_CHOICES = [
  "Window Cleaning",
  "Pressure Washing",
  "Gutter Cleaning",
  "Soft Wash",
  "House Washing",
  "Roof Cleaning",
  "Solar Panel Cleaning",
  "Christmas Lights",
] as const;
export const DEFAULT_SERVICES = SERVICE_CHOICES.slice(0, 4);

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
};

type StepKey = "prices" | "customer" | "quote" | "job" | "invoice" | "cards" | "team" | "door";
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
};

const ORDER: Record<Goal | "default", StepKey[]> = {
  paid: ["prices", "customer", "invoice", "cards", "team"],
  schedule: ["customer", "job", "team", "prices", "invoice"],
  quotes: ["prices", "customer", "quote", "cards", "team"],
  doors: ["door", "customer", "quote", "team", "prices"],
  default: ["prices", "customer", "quote", "job", "invoice"],
};

/** Five steps at most, in the order that gets them to what they signed up for. Solo owners skip the invite. */
export function firstWeekSteps(goal: Goal | undefined, teamSize: TeamSize | undefined, facts: SetupFacts): FirstWeekStep[] {
  let keys = ORDER[goal ?? "default"];
  if (teamSize === "solo") keys = keys.filter((k) => k !== "team");
  return keys.map((key) => ({ key, ...STEPS[key](facts) }));
}
