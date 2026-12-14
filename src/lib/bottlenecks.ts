/**
 * The questions behind "what's holding you back". The wall ladder says where businesses usually stall by revenue, but two
 * businesses at the same revenue stall for different reasons: one can't get enough requests, another is booked solid, a third
 * loses its quotes to slow replies. A few plain questions, plus the numbers Squall already has, point at which one it is.
 */
export type Area = "leads" | "closing" | "capacity" | "team" | "repeat" | "price" | "office" | "profit";

export type Option = { value: string; label: string; scores: Partial<Record<Area, number>> };
export type Question = { key: string; ask: string; why: string; options: Option[] };

export const QUESTIONS: Question[] = [
  {
    key: "quotes",
    ask: "How many quotes do you give in a normal week?",
    why: "Every sale starts as a request. This is compared with what your goal needs.",
    options: [
      { value: "lt3", label: "Fewer than 3", scores: {} },
      { value: "3to9", label: "3 to 9", scores: {} },
      { value: "10to24", label: "10 to 24", scores: {} },
      { value: "25plus", label: "25 or more", scores: {} },
    ],
  },
  {
    key: "response",
    ask: "How fast do you answer a new request?",
    why: "The first person to reply usually wins the job.",
    options: [
      { value: "hour", label: "Within the hour", scores: {} },
      { value: "day", label: "The same day", scores: { closing: 1 } },
      { value: "next", label: "The next day or later", scores: { closing: 2 } },
      { value: "slow", label: "Whenever I get to it", scores: { closing: 3, office: 1 } },
    ],
  },
  {
    key: "followup",
    ask: "When a quote goes quiet, what happens?",
    why: "Many sales come on the second or third nudge.",
    options: [
      { value: "auto", label: "Squall follows up for me", scores: {} },
      { value: "once", label: "I follow up once", scores: { closing: 1 } },
      { value: "some", label: "I remember sometimes", scores: { closing: 2 } },
      { value: "none", label: "Nothing", scores: { closing: 3 } },
    ],
  },
  {
    key: "booked",
    ask: "How far ahead are you booked?",
    why: "Booked solid means you can't take more work. Open days mean not enough is coming in.",
    options: [
      { value: "open", label: "I have open days this week", scores: { leads: 2 } },
      { value: "week", label: "About 1 to 2 weeks", scores: { leads: 1 } },
      { value: "month", label: "3 to 4 weeks", scores: { capacity: 2 } },
      { value: "full", label: "More than a month", scores: { capacity: 3 } },
    ],
  },
  {
    key: "tools",
    ask: "Where does most of your week go?",
    why: "If you're on the tools all day, there's no time left to sell or build the business.",
    options: [
      { value: "tools", label: "On the tools", scores: { team: 3 } },
      { value: "half", label: "Half working, half selling and running it", scores: { team: 1 } },
      { value: "run", label: "Selling and running the business", scores: {} },
    ],
  },
  {
    key: "withoutyou",
    ask: "Can a crew do a job well without you there?",
    why: "Growth stops at the number of jobs you can personally check.",
    options: [
      { value: "no", label: "No, I check everything", scores: { team: 3 } },
      { value: "some", label: "Some jobs", scores: { team: 2 } },
      { value: "lists", label: "Yes, with checklists", scores: {} },
      { value: "yes", label: "Yes, fully", scores: {} },
    ],
  },
  {
    key: "offerplan",
    ask: "Do you offer a service plan at every house?",
    why: "Plans are the one thing that puts next year's work on the calendar before the year starts.",
    options: [
      { value: "never", label: "No", scores: { repeat: 3 } },
      { value: "sometimes", label: "Sometimes", scores: { repeat: 2 } },
      { value: "mostly", label: "Most houses", scores: { repeat: 1 } },
      { value: "always", label: "Every house", scores: {} },
    ],
  },
  {
    key: "comeback",
    ask: "Out of 10 customers, how many book you again within a year?",
    why: "Winning a new customer costs far more than keeping one.",
    options: [
      { value: "lt2", label: "Fewer than 2", scores: { repeat: 3 } },
      { value: "2to4", label: "2 to 4", scores: { repeat: 2 } },
      { value: "5to7", label: "5 to 7", scores: { repeat: 1 } },
      { value: "8plus", label: "8 or more", scores: {} },
    ],
  },
  {
    key: "priceRaise",
    ask: "When did you last raise your prices?",
    why: "Costs go up every year. A price that never moves quietly shrinks your profit.",
    options: [
      { value: "never", label: "I haven't", scores: { price: 3, profit: 1 } },
      { value: "old", label: "More than 2 years ago", scores: { price: 3 } },
      { value: "last", label: "Last year", scores: { price: 1 } },
      { value: "now", label: "This year", scores: {} },
    ],
  },
  {
    key: "invoicing",
    ask: "How do invoices and getting paid work?",
    why: "Chasing money and typing invoices is time that doesn't grow the business.",
    options: [
      { value: "hand", label: "By hand, when I remember", scores: { office: 3, profit: 1 } },
      { value: "same", label: "I send them myself the same day", scores: { office: 1 } },
      { value: "auto", label: "Sent and paid online automatically", scores: {} },
    ],
  },
  {
    key: "profit",
    ask: "Do you know what you keep on each job?",
    why: "Growing a job that loses money loses more money.",
    options: [
      { value: "no", label: "No", scores: { profit: 3 } },
      { value: "rough", label: "Roughly", scores: { profit: 1 } },
      { value: "yes", label: "Yes, to the dollar", scores: {} },
    ],
  },
];

export const AREAS: Record<Area, { title: string; sub: string; actions: string[] }> = {
  leads: {
    title: "Not enough requests coming in",
    sub: "You have room to do more work than you're being asked for.",
    actions: [
      "Put the booking form on your website and on every sign and flyer. Give each one its own QR code so you can see which ones bring jobs.",
      "Knock a set number of doors every week, starting next to jobs you just finished. The canvassing map tracks them for you.",
      "Ask every happy customer for a review and one referral, the same day as the job.",
      "Set a monthly ad budget and keep it steady instead of only spending when it's slow.",
    ],
  },
  closing: {
    title: "Quotes aren't turning into jobs",
    sub: "People ask, but not enough say yes.",
    actions: [
      "Answer new requests within the hour. A text with your quote link works.",
      "Turn on an automation that follows up on a quote after 2 days and again after 5.",
      "Offer two options on a quote (good and best). People pick between them instead of saying no.",
      "Show before and after photos and reviews on the quote.",
    ],
  },
  capacity: {
    title: "You're booked solid",
    sub: "More requests won't help until you can do more work.",
    actions: [
      "Hire a helper or a second crew before you're completely full, since hiring takes a month or two.",
      "Raise prices on your busiest days and for the jobs you like least.",
      "Use the day route planner to fit more houses into each day.",
      "Move one-time work to service plans, so slow weeks fill from a calendar you already have.",
    ],
  },
  team: {
    title: "Everything runs through you",
    sub: "You are the limit on how much gets done.",
    actions: [
      "Write a checklist for each service so a new hire can follow it without you.",
      "Train one person to run a job alone, and pay them more for it.",
      "Take one day a week off the tools to quote and sell.",
      "Give each person their own login and role on the Team page, so you aren't passing along every detail.",
    ],
  },
  repeat: {
    title: "Customers aren't coming back",
    sub: "You're paying to win the same customers again each year.",
    actions: [
      "Offer a service plan at every house. Two or three visits a year at a plan price sells easily when you're already there.",
      "Use the Due for service page to rebook customers who haven't had a visit in a year.",
      "Send a reminder before their usual time of year.",
    ],
  },
  price: {
    title: "Your prices have fallen behind",
    sub: "More work at the same price is more work for less pay.",
    actions: [
      "Raise prices 5 to 10% on new quotes first and see what happens to your close rate.",
      "Set a minimum price per job so small jobs don't lose money.",
      "Keep older customers at their price for a year, then move them up with a note.",
    ],
  },
  office: {
    title: "Admin is eating your time",
    sub: "Every hour on paperwork is an hour not selling or working.",
    actions: [
      "Send the invoice from the finished job and let customers pay by card online.",
      "Turn on automatic payment reminders instead of chasing by hand.",
      "Let customers book and get reminders themselves.",
    ],
  },
  profit: {
    title: "You don't know what you keep",
    sub: "Growing without knowing your profit per job can grow a loss.",
    actions: [
      "Add job expenses and each tech's pay to jobs. Squall shows profit per job.",
      "Drop or reprice the jobs that lose money.",
      "Look at profit by service once a month, not only total revenue.",
    ],
  },
};

export type Diagnosis = { area: Area; title: string; sub: string; score: number; reasons: string[]; actions: string[] };

export type DiagnosisFacts = {
  /** Quotes a week the goal needs. */
  quotesPerWeekNeeded: number;
  /** The close rate from the last quotes, when there are enough to say. */
  historyWinRate: number | null;
  historyQuotes: number;
  /** Share of new customers on a plan, from the mix. */
  planShare: number;
};

const QUOTE_MID: Record<string, number> = { lt3: 2, "3to9": 6, "10to24": 17, "25plus": 30 };

/** Ranks what's holding the business back, most likely first, from the answers and the numbers Squall has. */
export function diagnose(answers: Record<string, string | undefined>, f: DiagnosisFacts): Diagnosis[] {
  const score: Partial<Record<Area, number>> = {};
  const reasons: Partial<Record<Area, string[]>> = {};
  const add = (a: Area, n: number, why: string) => {
    if (n <= 0) return;
    score[a] = (score[a] ?? 0) + n;
    (reasons[a] ??= []).push(why);
  };
  for (const q of QUESTIONS) {
    const a = answers[q.key];
    const o = q.options.find((x) => x.value === a);
    if (!o) continue;
    for (const [area, n] of Object.entries(o.scores) as [Area, number][]) add(area, n, `${q.ask} "${o.label}".`);
  }
  const quoted = QUOTE_MID[answers.quotes ?? ""];
  if (quoted !== undefined && f.quotesPerWeekNeeded > 0) {
    const ratio = quoted / f.quotesPerWeekNeeded;
    const need = Math.ceil(f.quotesPerWeekNeeded);
    if (ratio < 0.5) add("leads", 3, `You give about ${quoted} quotes a week and this goal needs about ${need}.`);
    else if (ratio < 1) add("leads", 2, `You give about ${quoted} quotes a week and this goal needs about ${need}.`);
    else if (ratio < 1.3) add("leads", 1, `You give about ${quoted} quotes a week, only just enough for the ${need} this goal needs.`);
  }
  if (f.historyWinRate !== null && f.historyQuotes >= 5 && f.historyWinRate < 0.25) {
    add("closing", 2, `Your last ${f.historyQuotes} quotes closed at ${Math.round(f.historyWinRate * 100)}%.`);
  }
  if (f.planShare < 0.15) add("repeat", 1, `Only ${Math.round(f.planShare * 100)}% of new customers take a plan in your mix.`);

  return (Object.keys(score) as Area[])
    .filter((a) => (score[a] ?? 0) >= 2)
    .sort((a, b) => (score[b] ?? 0) - (score[a] ?? 0))
    .map((a) => ({ area: a, ...AREAS[a], score: score[a] ?? 0, reasons: reasons[a] ?? [] }));
}
