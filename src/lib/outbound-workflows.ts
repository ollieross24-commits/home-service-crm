import { z } from "zod";
import { TZDate } from "@date-fns/tz";
import { addDays, format, startOfDay } from "date-fns";
import { askedFor, askedProblem } from "./file-requests";
import { parseMoneyToCents } from "./money";
import { prospectRules, type ProspectRule } from "./outbound-filters";
import { MAX_PRICE, MIN_CHARGE } from "./shop";

/**
 * Workflows for outbound: when something happens to a prospect, do these steps. A step list is a tree. "If" and
 * the waits for something have two branches, and whoever finishes a branch carries on with the step after it. Shared by the
 * builder and the engine, so what you see is what runs.
 */

// ---- What starts one ----

export const TRIGGERS = ["added", "form", "tag", "untag", "score", "call", "detail", "note", "todo_added", "todo_done", "replied", "clicked", "bounced", "text_failed", "stopped", "booked", "canceled", "showed", "no_show", "deal_added", "deal_stage", "quiet", "won", "lost", "proposal_sent", "proposal_opened", "signed", "proposal_paid", "declined", "pay_asked", "file", "course_started", "lesson", "course_finished", "bought", "order_sent", "refunded", "left_order", "pay_failed", "sub_ended", "app", "report", "date", "manual"] as const;
export type TriggerType = (typeof TRIGGERS)[number];
/** `option` is what narrows it down: a tag, a call result, a link, a booking page, a stage, a course, a product, a date, or where they came from. */
export type TriggerOption = "source" | "form" | "tag" | "outcome" | "link" | "booking" | "stage" | "course" | "product" | "app" | "detail" | "channel" | "date" | "score" | null;
export const TRIGGER_INFO: Record<TriggerType, { label: string; event: string | null; option: TriggerOption; any: string }> = {
  added: { label: "A prospect is added", event: "outbound.prospect_added", option: "source", any: "From anywhere" },
  form: { label: "A form is filled in", event: "outbound.form", option: "form", any: "Any form or landing page" },
  tag: { label: "A tag is added", event: "outbound.tag_added", option: "tag", any: "Any tag" },
  untag: { label: "A tag is taken off", event: "outbound.tag_removed", option: "tag", any: "Any tag" },
  score: { label: "Their score reaches a number", event: "outbound.score_changed", option: "score", any: "" },
  call: { label: "A call is logged", event: "outbound.call_logged", option: "outcome", any: "Any result" },
  replied: { label: "They reply", event: "outbound.replied", option: null, any: "" },
  clicked: { label: "They tap a trigger link", event: "outbound.clicked", option: "link", any: "Any link" },
  detail: { label: "One of their details changes", event: "outbound.detail_changed", option: "detail", any: "Any detail" },
  note: { label: "Somebody adds a note", event: "outbound.note_added", option: null, any: "" },
  todo_added: { label: "A to-do is added", event: "outbound.todo_added", option: null, any: "" },
  todo_done: { label: "A to-do is checked off", event: "outbound.todo_done", option: null, any: "" },
  bounced: { label: "An email to them comes back", event: "outbound.email_bounced", option: null, any: "" },
  text_failed: { label: "A text to them fails", event: "outbound.text_failed", option: null, any: "" },
  stopped: { label: "They stop your emails or texts", event: "outbound.stopped", option: "channel", any: "Either one" },
  booked: { label: "They book a meeting", event: "outbound.booked", option: "booking", any: "Any booking page" },
  canceled: { label: "A meeting is canceled", event: "outbound.booking_canceled", option: "booking", any: "Any booking page" },
  showed: { label: "They show up to a meeting", event: "outbound.meeting_done", option: "booking", any: "Any booking page" },
  no_show: { label: "They miss a meeting", event: "outbound.no_show", option: "booking", any: "Any booking page" },
  deal_added: { label: "A deal is added", event: "outbound.deal_created", option: "stage", any: "Any stage" },
  deal_stage: { label: "A deal moves stage", event: "outbound.deal_stage", option: "stage", any: "Any stage" },
  quiet: { label: "A deal sits still", event: null, option: "stage", any: "In any stage" },
  won: { label: "A deal is won", event: "outbound.deal_won", option: null, any: "" },
  lost: { label: "A deal is lost", event: "outbound.deal_lost", option: null, any: "" },
  proposal_sent: { label: "A proposal is sent", event: "outbound.proposal_sent", option: null, any: "" },
  proposal_opened: { label: "They open a proposal", event: "outbound.proposal_opened", option: null, any: "" },
  signed: { label: "A proposal is signed", event: "outbound.proposal_signed", option: null, any: "" },
  proposal_paid: { label: "They pay for a proposal", event: "outbound.proposal_paid", option: null, any: "" },
  declined: { label: "They turn a proposal down", event: "outbound.proposal_declined", option: null, any: "" },
  pay_asked: { label: "You ask them for a payment", event: "outbound.pay_asked", option: null, any: "" },
  file: { label: "They send you a file", event: "outbound.file_received", option: null, any: "" },
  course_started: { label: "They start a course", event: "outbound.course_started", option: "course", any: "Any course" },
  lesson: { label: "They finish a lesson", event: "outbound.lesson_done", option: "course", any: "Any course" },
  course_finished: { label: "They finish a course", event: "outbound.course_finished", option: "course", any: "Any course" },
  bought: { label: "They buy something", event: "outbound.order_paid", option: "product", any: "Any product" },
  order_sent: { label: "You mark their order as sent", event: "outbound.order_sent", option: "product", any: "Any product" },
  refunded: { label: "They get money back", event: "outbound.refunded", option: null, any: "" },
  left_order: { label: "They start to pay but don't finish", event: "outbound.order_left", option: "product", any: "Any product" },
  pay_failed: { label: "Their monthly or yearly payment fails", event: "outbound.payment_late", option: "product", any: "Any product" },
  sub_ended: { label: "Their subscription ends", event: "outbound.subscription_ended", option: "product", any: "Any product" },
  app: { label: "Another app sends them in", event: "outbound.app_in", option: "app", any: "Any app" },
  report: { label: "They open their website report", event: "outbound.report_opened", option: null, any: "" },
  date: { label: "A date comes up", event: null, option: "date", any: "Choose a date" },
  manual: { label: "You add them yourself", event: null, option: null, any: "" },
};
/** The long list, in the order somebody looks for things. Every trigger is in exactly one group. */
export const TRIGGER_GROUPS: { label: string; types: readonly TriggerType[] }[] = [
  { label: "Prospects", types: ["added", "form", "app", "tag", "untag", "score", "detail", "note", "todo_added", "todo_done", "date", "manual"] },
  { label: "Calls and messages", types: ["call", "replied", "clicked", "report", "bounced", "text_failed", "stopped"] },
  { label: "Meetings", types: ["booked", "canceled", "showed", "no_show"] },
  { label: "Deals and proposals", types: ["deal_added", "deal_stage", "quiet", "won", "lost", "proposal_sent", "proposal_opened", "signed", "proposal_paid", "declined"] },
  { label: "Payments and orders", types: ["pay_asked", "bought", "order_sent", "refunded", "left_order", "pay_failed", "sub_ended"] },
  { label: "Courses and files", types: ["course_started", "lesson", "course_finished", "file"] },
];
export const STOPPED = [{ value: "email", label: "Emails" }, { value: "sms", label: "Texts" }] as const;
export const SOURCES = [
  { value: "form", label: "A form or landing page" },
  { value: "booking", label: "A booking page" },
  { value: "app", label: "Another app" },
  { value: "manual", label: "Added by hand" },
] as const;

export const triggerInput = z.object({
  type: z.enum(TRIGGERS),
  value: z.string().trim().max(80).default(""),
  rules: prospectRules.default([]),
  /** How long a deal sits still, or how far from the date: below zero is before it. */
  days: z.number().int().min(-365).max(365).optional(),
  /** The same day every year, like a birthday or a renewal. */
  yearly: z.boolean().optional(),
});
export type Trigger = z.infer<typeof triggerInput>;
/** The open deal's own close date, next to the date fields people make themselves. */
export const CLOSE_DATE = "deal.close";
/** What "Fill in a detail" can change besides your own fields. The dot keeps them apart from a field somebody calls City. */
export const OWN_DETAILS = [{ key: "own.city", column: "city", label: "City" }, { key: "own.niche", column: "niche", label: "Niche" }] as const;
/** Nothing happens to start these. The timer looks for them. */
export const TIMED: readonly TriggerType[] = ["quiet", "date"];

/** What somebody can wait for halfway through. Being added has happened by then, and replies have a step of their own. */
export const WAITABLE = TRIGGERS.filter((t) => TRIGGER_INFO[t].event && t !== "added" && t !== "replied");

/** What can move somebody ahead to a step. Unlike a wait, a reply counts here too. */
export const GOALS = TRIGGERS.filter((t) => WAITABLE.includes(t) || t === "replied");

export function triggerProblem(t: Trigger): string | null {
  if (t.type === "date" && !t.value) return "Choose which date starts it";
  if (t.type === "score" && !(Number(t.value) >= 1)) return "Say which score starts it";
  if (t.type === "quiet" && !((t.days ?? 0) >= 1)) return "Say how many days a deal has to sit still";
  return null;
}

/**
 * The dates somebody must have on record for a date trigger to be due on `due`, a local day. Every year: any year up to
 * that one, and February 29 counts on the 28th when there is no 29th.
 */
export function datesFor(t: Pick<Trigger, "days" | "yearly">, due: Date): { on: string; monthDays: string[] | null } {
  const on = format(addDays(due, -(t.days ?? 0)), "yyyy-MM-dd");
  if (!t.yearly) return { on, monthDays: null };
  const leap = new Date(Date.UTC(Number(on.slice(0, 4)), 1, 29)).getUTCMonth() === 1;
  return { on, monthDays: on.endsWith("02-28") && !leap ? ["02-28", "02-29"] : [on.slice(5)] };
}

type Payload = Record<string, unknown>;
/** Whether an event is the one a trigger waits for. The prospect filter is checked separately, in the database. */
export function triggerMatches(t: Trigger, type: string, payload: Payload): boolean {
  const info = TRIGGER_INFO[t.type];
  if (!info.event || info.event !== type) return false;
  // Only on the way up, and only when it passes the number. Someone who is already above it doesn't start again.
  if (t.type === "score") return Number(t.value) >= 1 && Number(payload.from) < Number(t.value) && Number(payload.to) >= Number(t.value);
  const has: Record<Exclude<TriggerOption, null | "date" | "score">, unknown> = { source: sourceOf(payload.source), form: payload.formId, tag: payload.tag, outcome: payload.outcome, link: payload.linkId, booking: payload.typeId, stage: payload.stageId, course: payload.courseId, product: payload.productIds, app: payload.appId, detail: payload.keys, channel: payload.channel };
  if (!info.option || info.option === "date" || info.option === "score" || !t.value) return true;
  // An order can hold several products, and one save can change several details. Any of them counts.
  if (info.option === "product" || info.option === "detail") return Array.isArray(has[info.option]) && (has[info.option] as unknown[]).includes(t.value);
  return info.option === "tag" ? String(has.tag ?? "").toLowerCase() === t.value.toLowerCase() : has[info.option] === t.value;
}
const sourceOf = (s: unknown) => (s === "manual" ? s : typeof s === "string" && /^booking/i.test(s) ? "booking" : typeof s === "string" && s.startsWith("App: ") ? "app" : "form");

// ---- Steps ----

export const STEP_TYPES = ["text", "email", "wait", "window", "wait_reply", "until", "goal", "if", "split", "stop", "tag", "points", "field", "list", "note", "dnd", "meeting", "flow", "report", "deal", "close", "proposal", "pay", "course", "ask", "owner", "unown", "todo", "call_back", "notify", "app"] as const;
export type StepType = (typeof STEP_TYPES)[number];
export type StepOf = {
  text: { body: string };
  email: { subject: string; body: string };
  wait: { minutes: number };
  /** Goes on at once inside these hours, on the prospect's own clock. 0 is Sunday. */
  window: { days: number[]; from: string; to: string };
  wait_reply: { minutes: number; yes: Step[]; no: Step[] };
  /** The first branch as soon as it happens, the second when the time is up. */
  until: { minutes: number; on: Pick<Trigger, "type" | "value">; yes: Step[]; no: Step[] };
  /** Whoever is still above this step jumps here as soon as it happens. `miss` is for somebody who gets here without it. */
  goal: { on: Pick<Trigger, "type" | "value">; miss: "on" | "stop" };
  if: { rules: ProspectRule[]; yes: Step[]; no: Step[] };
  /** `percent` of people, drawn by lot, go the first way. */
  split: { percent: number; yes: Step[]; no: Step[] };
  tag: { add: string; remove: string };
  /** Added to their score. Below zero takes points off. */
  points: { n: number };
  /** One of your own fields, or their city or niche. For a date, `value` is the number of days from the day it runs. */
  field: { key: string; value: string };
  deal: { stageId: string };
  close: { status: "won" | "lost"; reason: string };
  /** With several people they take turns. `free` leaves prospects alone that already belong to somebody. */
  owner: { userIds: string[]; free: boolean };
  list: { listId: string };
  todo: { title: string; hours: number; userId: string };
  call_back: { hours: number };
  notify: { title: string; userId: string };
  note: { body: string };
  /** Stops them. There is no step that allows messages again, because only they can. */
  dnd: { channel: "both" | "email" | "sms" };
  /** For the last meeting that has started. */
  meeting: { status: "done" | "no_show" };
  /** From one of your own templates. They can sign it for this many days. */
  proposal: { templateId: string; days: number };
  /** `amount` stays as it was typed. */
  pay: { what: string; amount: string; taxable: boolean };
  course: { courseId: string; leave: boolean };
  unown: object;
  /** One thing a line. They wait on the client page until a file comes in. */
  ask: { what: string };
  flow: { workflowId: string; leave: boolean };
  app: { appId: string };
  report: object;
  stop: object;
};
export type Step = { [K in StepType]: { id: string; type: K } & StepOf[K] }[StepType];
export const FORKS = ["if", "wait_reply", "until", "split"] as const;
export type Branching = Extract<Step, { type: (typeof FORKS)[number] }>;
export const isFork = (t: StepType) => (FORKS as readonly StepType[]).includes(t);
export const branches = (s: Step): s is Branching => isFork(s.type);

export const STEP_INFO: Record<StepType, { label: string; group: "Message" | "Timing" | "Update" | "Sales and clients" | "Your team" | "Other apps" }> = {
  text: { label: "Send a text", group: "Message" },
  email: { label: "Send an email", group: "Message" },
  wait: { label: "Wait", group: "Timing" },
  window: { label: "Wait for a good time", group: "Timing" },
  wait_reply: { label: "Wait for a reply", group: "Timing" },
  until: { label: "Wait until something happens", group: "Timing" },
  goal: { label: "Skip ahead to here", group: "Timing" },
  if: { label: "Check something", group: "Timing" },
  split: { label: "Split people by lot", group: "Timing" },
  stop: { label: "Stop here", group: "Timing" },
  tag: { label: "Change tags", group: "Update" },
  points: { label: "Change their score", group: "Update" },
  field: { label: "Fill in a detail", group: "Update" },
  deal: { label: "Move or add a deal", group: "Sales and clients" },
  close: { label: "Close their deal", group: "Sales and clients" },
  owner: { label: "Give them to someone", group: "Your team" },
  list: { label: "Move to a call list", group: "Update" },
  note: { label: "Add a note", group: "Update" },
  dnd: { label: "Stop messaging them", group: "Update" },
  meeting: { label: "Mark their meeting", group: "Update" },
  proposal: { label: "Make a proposal", group: "Sales and clients" },
  pay: { label: "Ask for a payment", group: "Sales and clients" },
  course: { label: "Give or end a course", group: "Sales and clients" },
  ask: { label: "Ask for files", group: "Sales and clients" },
  unown: { label: "Take them off their owner", group: "Your team" },
  todo: { label: "Add a to-do", group: "Your team" },
  call_back: { label: "Put in the call queue", group: "Your team" },
  notify: { label: "Alert someone", group: "Your team" },
  report: { label: "Check their website", group: "Update" },
  flow: { label: "Start or stop another workflow", group: "Update" },
  app: { label: "Send to Make or Zapier", group: "Other apps" },
};

const id = z.string().regex(/^[a-z0-9]{4,12}$/);
const ref = z.union([z.uuid(), z.literal("")]);
const minutes = z.number().int().min(1).max(525_600);
const hours = z.number().int().min(0).max(8760);
const clock = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/);
export const MAX_DEPTH = 4;
export const MAX_STEPS = 60;
export const stepInput: z.ZodType<Step> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.object({ id, type: z.literal("text"), body: z.string().max(1000) }),
    z.object({ id, type: z.literal("email"), subject: z.string().trim().max(200), body: z.string().max(10_000) }),
    z.object({ id, type: z.literal("wait"), minutes }),
    z.object({ id, type: z.literal("window"), days: z.array(z.number().int().min(0).max(6)).max(7), from: clock, to: clock }),
    z.object({ id, type: z.literal("wait_reply"), minutes, yes: z.array(stepInput).max(MAX_STEPS), no: z.array(stepInput).max(MAX_STEPS) }),
    z.object({ id, type: z.literal("until"), minutes, on: z.object({ type: z.enum(TRIGGERS).refine((t) => WAITABLE.includes(t), "Choose something else to wait for"), value: z.string().trim().max(80) }), yes: z.array(stepInput).max(MAX_STEPS), no: z.array(stepInput).max(MAX_STEPS) }),
    z.object({ id, type: z.literal("goal"), on: z.object({ type: z.enum(TRIGGERS).refine((t) => GOALS.includes(t), "Choose something else to skip ahead for"), value: z.string().trim().max(80) }), miss: z.enum(["on", "stop"]) }),
    z.object({ id, type: z.literal("if"), rules: prospectRules, yes: z.array(stepInput).max(MAX_STEPS), no: z.array(stepInput).max(MAX_STEPS) }),
    z.object({ id, type: z.literal("split"), percent: z.number().int().min(1).max(99), yes: z.array(stepInput).max(MAX_STEPS), no: z.array(stepInput).max(MAX_STEPS) }),
    z.object({ id, type: z.literal("tag"), add: z.string().max(40), remove: z.string().max(40) }),
    z.object({ id, type: z.literal("points"), n: z.number().int().min(-1000).max(1000) }),
    z.object({ id, type: z.literal("field"), key: z.string().trim().max(80), value: z.string().trim().max(1000) }),
    z.object({ id, type: z.literal("deal"), stageId: ref }),
    z.object({ id, type: z.literal("close"), status: z.enum(["won", "lost"]), reason: z.string().trim().max(200) }),
    z.object({ id, type: z.literal("owner"), userIds: z.array(z.uuid()).max(50), free: z.boolean() }),
    z.object({ id, type: z.literal("list"), listId: ref }),
    z.object({ id, type: z.literal("todo"), title: z.string().trim().max(200), hours, userId: ref }),
    z.object({ id, type: z.literal("call_back"), hours }),
    z.object({ id, type: z.literal("notify"), title: z.string().trim().max(200), userId: ref }),
    z.object({ id, type: z.literal("note"), body: z.string().trim().max(2000) }),
    z.object({ id, type: z.literal("dnd"), channel: z.enum(["both", "email", "sms"]) }),
    z.object({ id, type: z.literal("meeting"), status: z.enum(["done", "no_show"]) }),
    z.object({ id, type: z.literal("proposal"), templateId: ref, days: z.number().int().min(1).max(365) }),
    z.object({ id, type: z.literal("pay"), what: z.string().trim().max(120), amount: z.string().trim().max(20), taxable: z.boolean() }),
    z.object({ id, type: z.literal("course"), courseId: ref, leave: z.boolean() }),
    z.object({ id, type: z.literal("unown") }),
    z.object({ id, type: z.literal("ask"), what: z.string().trim().max(2000) }),
    z.object({ id, type: z.literal("flow"), workflowId: ref, leave: z.boolean() }),
    z.object({ id, type: z.literal("app"), appId: ref }),
    z.object({ id, type: z.literal("report") }),
    z.object({ id, type: z.literal("stop") }),
  ]),
) as unknown as z.ZodType<Step>;

export const newId = () => Math.random().toString(36).slice(2, 10).padEnd(8, "0");
export function newStep(type: StepType): Step {
  const base = { id: newId() };
  const make: { [K in StepType]: StepOf[K] } = {
    text: { body: "" }, email: { subject: "", body: "" }, wait: { minutes: 1440 }, window: { days: [1, 2, 3, 4, 5], from: "09:00", to: "17:00" }, split: { percent: 50, yes: [], no: [] }, field: { key: "", value: "" }, close: { status: "lost", reason: "" }, flow: { workflowId: "", leave: false }, wait_reply: { minutes: 2880, yes: [], no: [] }, until: { minutes: 2880, on: { type: "booked", value: "" }, yes: [], no: [] }, if: { rules: [], yes: [], no: [] },
    tag: { add: "", remove: "" }, points: { n: 10 }, deal: { stageId: "" }, owner: { userIds: [], free: false }, list: { listId: "" }, todo: { title: "", hours: 24, userId: "" }, call_back: { hours: 0 }, notify: { title: "", userId: "" }, note: { body: "" }, ask: { what: "" }, goal: { on: { type: "booked", value: "" }, miss: "stop" }, dnd: { channel: "both" }, meeting: { status: "done" }, proposal: { templateId: "", days: 30 }, pay: { what: "", amount: "", taxable: true }, course: { courseId: "", leave: false }, unown: {}, app: { appId: "" }, report: {}, stop: {},
  };
  return { ...base, type, ...make[type] } as Step;
}

/** Every step, top to bottom, with the ones inside branches. */
export const flat = (steps: Step[]): Step[] => steps.flatMap((s) => (branches(s) ? [s, ...flat(s.yes), ...flat(s.no)] : [s]));
export const depth = (steps: Step[]): number => 1 + Math.max(0, ...steps.filter(branches).map((s) => Math.max(depth(s.yes), depth(s.no))));
export const findStep = (steps: Step[], stepId: string) => flat(steps).find((s) => s.id === stepId) ?? null;

/** The step that comes after this one. At the end of a branch that's the step after the fork. Null at the very end. */
export function after(steps: Step[], stepId: string, next: string | null = null): string | null {
  for (let i = 0; i < steps.length; i++) {
    const s = steps[i];
    const then = steps[i + 1]?.id ?? next;
    if (s.id === stepId) return then;
    if (branches(s)) {
      const side = [s.yes, s.no].find((b) => flat(b).some((x) => x.id === stepId));
      if (side) return after(side, stepId, then);
    }
  }
  return null;
}
/** The step on the top level that somebody is at or inside. Below zero when it isn't there any more. */
const topAt = (steps: Step[], stepId: string | null) => steps.findIndex((s) => s.id === stepId || (branches(s) && flat([...s.yes, ...s.no]).some((x) => x.id === stepId)));
/** The first step further down that this lets somebody skip to. Never one they already passed. */
export function goalFor(steps: Step[], stepId: string | null, type: string, payload: Record<string, unknown>): Extract<Step, { type: "goal" }> | null {
  const from = topAt(steps, stepId);
  if (from < 0) return null;
  for (const s of steps.slice(from + 1)) if (s.type === "goal" && triggerMatches({ ...s.on, rules: [] }, type, payload)) return s;
  return null;
}
/** Where someone goes from a fork. */
export const enter = (steps: Step[], fork: Branching, yes: boolean) => (yes ? fork.yes : fork.no)[0]?.id ?? after(steps, fork.id);

// ---- Checking ----

export const payCents = (s: Pick<StepOf["pay"], "amount">) => parseMoneyToCents(s.amount) ?? 0;
/** What still has to be filled in before a workflow can be turned on, by step. */
export function stepProblem(s: Step): string | null {
  switch (s.type) {
    case "text":
      return s.body.trim() ? null : "Write the text";
    case "email":
      return !s.subject ? "Add a subject" : s.body.trim() ? null : "Write the email";
    case "if":
      return !s.rules.length ? "Say what to check" : !s.yes.length && !s.no.length ? "Add a step to one of the branches" : null;
    case "window":
      return !s.days.length ? "Choose at least one day" : s.from < s.to ? null : "The end has to be after the start";
    case "until": {
      const problem = triggerProblem({ ...s.on, rules: [] });
      if (problem) return "Say which score to wait for";
    }
    // falls through
    case "split":
    case "wait_reply":
      return s.yes.length || s.no.length ? null : "Add a step to one of the branches";
    case "tag":
      return s.add.trim() || s.remove.trim() ? null : "Choose a tag";
    case "points":
      return s.n ? null : "Say how many points";
    case "deal":
      return s.stageId ? null : "Choose a stage";
    case "field":
      return s.key ? null : "Choose what to fill in";
    case "flow":
      return s.workflowId ? null : "Choose a workflow";
    case "owner":
      return s.userIds.length ? null : "Choose who";
    case "list":
      return s.listId ? null : "Choose a call list";
    case "todo":
      return s.title ? null : "Say what to do";
    case "notify":
      return s.title ? null : "Write the alert";
    case "note":
      return s.body ? null : "Write the note";
    case "goal":
      return triggerProblem({ ...s.on, rules: [] }) ? "Say which score to skip ahead for" : null;
    case "proposal":
      return s.templateId ? null : "Choose a template";
    case "course":
      return s.courseId ? null : "Choose a course";
    case "pay":
      if (s.what.length < 2) return "Say what it's for";
      return payCents(s) < MIN_CHARGE ? "Ask for at least $0.50" : payCents(s) > MAX_PRICE ? "That's more than one request can ask for" : null;
    case "ask":
      return askedProblem(askedFor(s.what));
    case "app":
      return s.appId ? null : "Choose an app";
    default:
      return null;
  }
}

export function workflowProblem(steps: Step[], trigger?: Trigger): string | null {
  const start = trigger && triggerProblem(trigger);
  if (start) return start;
  const all = flat(steps);
  if (!all.length) return "Add at least one step";
  if (all.length > MAX_STEPS) return `Use up to ${MAX_STEPS} steps`;
  if (depth(steps) > MAX_DEPTH) return "Too many branches inside branches. Split it into two workflows";
  if (all.filter((s) => s.type === "goal").length !== steps.filter((s) => s.type === "goal").length) return "Skip ahead to here can't be inside a branch. Put it after the branch";
  if (steps[0].type === "goal") return "Put a step before Skip ahead to here, so there's something to skip";
  if (new Set(all.map((s) => s.id)).size !== all.length) return "Two steps have the same id. Remove one and add it again";
  const bad = all.find(stepProblem);
  return bad ? `${STEP_INFO[bad.type].label}: ${stepProblem(bad)!.toLowerCase()}` : null;
}

export const waitLabel = (m: number) => {
  const [n, unit] = m % 1440 === 0 ? [m / 1440, "day"] : m % 60 === 0 ? [m / 60, "hour"] : [m, "minute"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
};

export const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"] as const;
/** "Mon to Fri", "Every day", "Mon, Wed, Fri". Weeks start on Monday, so a weekend reads as one stretch. */
export function dayNames(days: number[]): string {
  const at = [...new Set(days)].map((d) => (d + 6) % 7).sort((a, b) => a - b);
  const name = (i: number) => WEEK[(i + 1) % 7];
  if (at.length === 7) return "Every day";
  const run = at.length > 2 && at[at.length - 1] - at[0] === at.length - 1;
  return run ? `${name(at[0])} to ${name(at[at.length - 1])}` : at.map(name).join(", ");
}
/** "9 AM", "5:30 PM". */
export const clockText = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  return `${h % 12 || 12}${m ? `:${String(m).padStart(2, "0")}` : ""} ${h < 12 ? "AM" : "PM"}`;
};
export const zoned = (at: Date, tz: string | null | undefined) => {
  try {
    const t = new TZDate(at.getTime(), tz || "America/Toronto");
    if (!Number.isNaN(t.getHours())) return t;
  } catch {}
  return new TZDate(at.getTime(), "America/Toronto");
};
/** Now, when it's already a good time where they are, otherwise when the next good time starts. */
export function goodTime(s: StepOf["window"], tz: string | null | undefined, now: Date): Date {
  const today = startOfDay(zoned(now, tz));
  const at = (day: Date, clock: string) => {
    const [h, m] = clock.split(":").map(Number);
    const t = addDays(day, 0);
    t.setHours(h, m, 0, 0);
    return t.getTime();
  };
  for (let i = 0; i <= 7; i++) {
    const day = addDays(today, i);
    if (!s.days.includes(day.getDay())) continue;
    if (now.getTime() < at(day, s.from)) return new Date(at(day, s.from));
    if (now.getTime() < at(day, s.to)) return now;
  }
  return now;
}

// ---- Ready-made ----

export type Recipe = { key: string; name: string; what: string; trigger: Trigger; stopOnReply: boolean; stopOnBooked: boolean; again?: boolean; steps: () => Step[] };
const step = <K extends StepType>(type: K, v: Partial<StepOf[K]> = {}): Step => ({ ...newStep(type), ...v }) as Step;
const on = (type: TriggerType, value = ""): Trigger => ({ type, value, rules: [] });

export const RECIPES: Recipe[] = [
  {
    key: "new_lead",
    name: "Answer a new lead",
    what: "Texts back right away, reminds you to call, and follows up by email if they go quiet.",
    trigger: on("form"),
    stopOnReply: false,
    stopOnBooked: true,
    steps: () => [
      step("text", { body: "Hi {{first_name}}, it's {{my_name}} at {{my_company}}. Thanks for getting in touch. When's a good time to talk today?" }),
      step("todo", { title: "Call this new lead", hours: 0 }),
      step("wait_reply", {
        minutes: 1440,
        yes: [step("notify", { title: "A new lead wrote back" })],
        no: [step("email", { subject: "Still want to talk?", body: "Hi {{first_name}},\n\nYou asked about our services yesterday and I'd like to help. Reply with a time that works and I'll call you.\n\n{{my_name}}\n{{my_company}}" }), step("wait", { minutes: 4320 }), step("todo", { title: "Try this lead one more time", hours: 24 })],
      }),
    ],
  },
  {
    key: "unanswered",
    name: "Nobody left waiting",
    what: "When somebody writes and nobody has answered an hour later, it alerts you, in working hours only. If they're still waiting a day later, it goes on your to-do list.",
    trigger: on("replied"),
    stopOnReply: false,
    stopOnBooked: true,
    again: true,
    steps: () => [
      step("wait", { minutes: 60 }),
      step("window"),
      step("if", {
        rules: [{ field: "waiting", op: "yes", value: "" }],
        yes: [step("notify", { title: "Still waiting for an answer" }), step("wait", { minutes: 1380 }), step("if", { rules: [{ field: "waiting", op: "yes", value: "" }], yes: [step("todo", { title: "Answer them", hours: 0 })], no: [] })],
        no: [],
      }),
    ],
  },
  {
    key: "ad_lead",
    name: "Call ad leads first",
    what: "When a connected app sends someone in, like a Facebook ad, it alerts you and puts them at the top of your call queue.",
    trigger: on("app"),
    stopOnReply: true,
    stopOnBooked: true,
    steps: () => [step("notify", { title: "A new lead just came in. Call them now" }), step("call_back", { hours: 0 }), step("wait", { minutes: 60 }), step("if", { rules: [{ field: "attempts", op: "is", value: "0" }], yes: [step("todo", { title: "Nobody has called this lead yet", hours: 0 })], no: [] })],
  },
  {
    key: "report_read",
    name: "Call while they read their report",
    what: "When someone opens the website report you sent, they go to the top of your call queue. Two days later it reminds you to follow up.",
    trigger: on("report"),
    stopOnReply: true,
    stopOnBooked: true,
    steps: () => [step("call_back", { hours: 0 }), step("wait", { minutes: 2880 }), step("todo", { title: "Follow up on their website report", hours: 0 })],
  },
  {
    key: "no_show",
    name: "Missed meeting",
    what: "Asks for a new time the same day, then reminds you to call if they don't answer.",
    trigger: on("no_show"),
    stopOnReply: false,
    stopOnBooked: true,
    steps: () => [
      step("wait", { minutes: 15 }),
      step("text", { body: "Hi {{first_name}}, sorry we missed each other. What day works to try again? {{my_name}}, {{my_company}}" }),
      step("email", { subject: "Let's find another time", body: "Hi {{first_name}},\n\nWe missed each other today. Reply with a time that suits you and I'll set it up.\n\n{{my_name}}" }),
      step("wait_reply", { minutes: 1440, yes: [step("notify", { title: "They want to rebook" })], no: [step("todo", { title: "Call about the missed meeting", hours: 4 })] }),
    ],
  },
  {
    key: "until_booked",
    name: "Follow up until they book",
    what: "Four messages and calls over ten days. As soon as they book a meeting the rest is skipped, and you get a to-do to prepare for it.",
    trigger: on("manual"),
    stopOnReply: true,
    stopOnBooked: false,
    steps: () => [
      step("window"),
      step("email", { subject: "A time to talk", body: "Hi {{first_name}},\n\nI'd like to show you what we could do for {{company}}. It takes about 15 minutes.\n\nReply with a day that suits you and I'll set it up.\n\n{{my_name}}\n{{my_company}}" }),
      step("wait", { minutes: 4320 }),
      step("call_back", { hours: 0 }),
      step("wait", { minutes: 4320 }),
      step("window"),
      step("email", { subject: "Is this a bad time?", body: "Hi {{first_name}},\n\nI know it gets busy. Would next week be better? Reply with a day, or call me at {{my_phone}}.\n\n{{my_name}}" }),
      step("wait", { minutes: 5760 }),
      step("call_back", { hours: 0 }),
      step("wait", { minutes: 1440 }),
      step("goal", { on: { type: "booked", value: "" }, miss: "stop" }),
      step("todo", { title: "Prepare for their meeting", hours: 4 }),
    ],
  },
  {
    key: "text_failed",
    name: "Their number doesn't take texts",
    what: "When a text fails, it tags them and puts a to-do on your list to ask for another number.",
    trigger: on("text_failed"),
    stopOnReply: false,
    stopOnBooked: false,
    steps: () => [step("tag", { add: "needs another number" }), step("todo", { title: "Their number doesn't take texts. Ask for another one", hours: 24 })],
  },
  {
    key: "voicemail",
    name: "After a voicemail",
    what: "Sends a short email a few minutes after you leave a voicemail. Only goes to people you have consent for.",
    trigger: on("call", "voicemail"),
    stopOnReply: true,
    stopOnBooked: true,
    steps: () => [step("wait", { minutes: 10 }), step("email", { subject: "Just left you a voicemail", body: "Hi {{first_name}},\n\nI just tried {{company}} and left a message. If email is easier, reply here and tell me when to call.\n\n{{my_name}}\n{{my_phone}}" })],
  },
  {
    key: "quiet_deal",
    name: "Deal gone quiet",
    what: "When a deal hasn't changed stage for a week, puts a follow-up on your list and them in your call queue.",
    trigger: { type: "quiet", value: "", rules: [], days: 7 },
    stopOnReply: true,
    stopOnBooked: true,
    again: true,
    steps: () => [step("window"), step("todo", { title: "Follow up on this deal", hours: 4 }), step("call_back", { hours: 0 })],
  },
  {
    key: "renewal",
    name: "Renewal coming up",
    what: "A month before a date on their record, every year, reminds you to call and sends them a short email. Pick the date first.",
    trigger: { type: "date", value: "", rules: [], days: -30, yearly: true },
    stopOnReply: true,
    stopOnBooked: true,
    again: true,
    steps: () => [
      step("todo", { title: "Talk to them about renewing", hours: 48 }),
      step("window"),
      step("email", { subject: "Your renewal is coming up", body: "Hi {{first_name}},\n\nYour agreement with us comes up for renewal next month. I'd like to go over what's working and what you want changed.\n\nReply with a time that suits you and I'll call.\n\n{{my_name}}\n{{my_phone}}" }),
    ],
  },
  {
    key: "unsigned",
    name: "Proposal not signed yet",
    what: "Checks in by email after two days and puts a call on your list after four. Stops when the deal closes or they write back.",
    trigger: on("proposal_sent"),
    stopOnReply: true,
    stopOnBooked: true,
    steps: () => [
      step("wait", { minutes: 2880 }),
      step("if", {
        rules: [{ field: "openDeal", op: "yes", value: "" }],
        yes: [
          step("email", { subject: "Any questions about the proposal?", body: "Hi {{first_name}},\n\nI wanted to check whether anything in the proposal needs changing. Reply here with your questions, or call me at {{my_phone}}.\n\n{{my_name}}" }),
          step("wait", { minutes: 2880 }),
          step("if", { rules: [{ field: "openDeal", op: "yes", value: "" }], yes: [step("todo", { title: "Call about the proposal", hours: 4 }), step("call_back", { hours: 0 })], no: [] }),
        ],
        no: [],
      }),
    ],
  },
  {
    key: "unpaid",
    name: "Payment not made yet",
    what: "Waits three days after you ask for a payment. If it still isn't paid, it sends one reminder with the link and puts a call on your list two days later.",
    trigger: on("pay_asked"),
    stopOnReply: true,
    stopOnBooked: false,
    again: true,
    steps: () => [
      step("until", {
        minutes: 4320, on: { type: "bought", value: "" }, yes: [],
        no: [
          step("window"),
          step("email", { subject: "A reminder about your payment", body: "Hi {{first_name}},\n\nThis is a reminder about the payment I asked for. You can see what it's for and pay by card here:\n{{payment_link}}\n\nIf something isn't right, reply and tell me.\n\n{{my_name}}\n{{my_company}}" }),
          step("until", { minutes: 2880, on: { type: "bought", value: "" }, yes: [], no: [step("todo", { title: "Call about the payment you asked for", hours: 4 })] }),
        ],
      }),
    ],
  },
  {
    key: "files",
    name: "Collect files from a new client",
    what: "When a proposal is signed, asks for their logo and photos on their client page and emails them the link. It reminds them once after three days, and puts a call on your list two days later.",
    trigger: on("signed"),
    stopOnReply: false,
    stopOnBooked: false,
    steps: () => [
      step("ask", { what: "Your logo, as large as you have it\nPhotos of your team and your recent work" }),
      step("email", { subject: "A few files to get started", body: "Hi {{first_name}},\n\nTo get started I need a few files from you. The list is on your page, and you can send them right there from your phone or computer.\n\n[Send the files]({{portal_link}})\n\nIf you don't have something on the list, reply and tell me.\n\n{{my_name}}\n{{my_company}}" }),
      step("until", {
        minutes: 4320, on: { type: "file", value: "" }, yes: [],
        no: [
          step("window"),
          step("email", { subject: "Still waiting for your files", body: "Hi {{first_name}},\n\nI can carry on as soon as I have the files on your page. A photo from your phone is fine if that's what you have.\n\n[Send the files]({{portal_link}})\n\n{{my_name}}\n{{my_company}}" }),
          step("until", { minutes: 2880, on: { type: "file", value: "" }, yes: [], no: [step("todo", { title: "Call about the files you're waiting for", hours: 4 })] }),
        ],
      }),
    ],
  },
  {
    key: "won",
    name: "Welcome a new client",
    what: "Tags them, sends a welcome email and reminds you to check in after two weeks.",
    trigger: on("won"),
    stopOnReply: false,
    stopOnBooked: false,
    steps: () => [step("tag", { add: "client" }), step("email", { subject: "Welcome to {{my_company}}", body: "Hi {{first_name}},\n\nThanks for choosing us. I'll be in touch shortly with next steps. If anything comes up before then, reply here or call {{my_phone}}.\n\n{{my_name}}" }), step("wait", { minutes: 20_160 }), step("todo", { title: "Check in with this client", hours: 24 })],
  },
];
