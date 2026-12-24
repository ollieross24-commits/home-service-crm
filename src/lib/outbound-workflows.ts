import { z } from "zod";
import { prospectRules, type ProspectRule } from "./outbound-filters";

/**
 * Workflows for outbound: when something happens to a prospect, do these steps. A step list is a tree. "If" and
 * "wait for a reply" have two branches, and whoever finishes a branch carries on with the step after it. Shared by the
 * builder and the engine, so what you see is what runs.
 */

// ---- What starts one ----

export const TRIGGERS = ["added", "form", "tag", "call", "replied", "clicked", "booked", "canceled", "showed", "no_show", "deal_added", "deal_stage", "won", "lost", "proposal_sent", "proposal_opened", "signed", "declined", "course_started", "course_finished", "app", "report", "manual"] as const;
export type TriggerType = (typeof TRIGGERS)[number];
/** `option` is what narrows it down: a tag, a call result, a link, a booking page, a stage, a course, or where they came from. */
export type TriggerOption = "source" | "form" | "tag" | "outcome" | "link" | "booking" | "stage" | "course" | "app" | null;
export const TRIGGER_INFO: Record<TriggerType, { label: string; event: string | null; option: TriggerOption; any: string }> = {
  added: { label: "A prospect is added", event: "outbound.prospect_added", option: "source", any: "From anywhere" },
  form: { label: "A form is filled in", event: "outbound.form", option: "form", any: "Any form or landing page" },
  tag: { label: "A tag is added", event: "outbound.tag_added", option: "tag", any: "Any tag" },
  call: { label: "A call is logged", event: "outbound.call_logged", option: "outcome", any: "Any result" },
  replied: { label: "They reply", event: "outbound.replied", option: null, any: "" },
  clicked: { label: "They tap a trigger link", event: "outbound.clicked", option: "link", any: "Any link" },
  booked: { label: "They book a meeting", event: "outbound.booked", option: "booking", any: "Any booking page" },
  canceled: { label: "A meeting is canceled", event: "outbound.booking_canceled", option: "booking", any: "Any booking page" },
  showed: { label: "They show up to a meeting", event: "outbound.meeting_done", option: "booking", any: "Any booking page" },
  no_show: { label: "They miss a meeting", event: "outbound.no_show", option: "booking", any: "Any booking page" },
  deal_added: { label: "A deal is added", event: "outbound.deal_created", option: "stage", any: "Any stage" },
  deal_stage: { label: "A deal moves stage", event: "outbound.deal_stage", option: "stage", any: "Any stage" },
  won: { label: "A deal is won", event: "outbound.deal_won", option: null, any: "" },
  lost: { label: "A deal is lost", event: "outbound.deal_lost", option: null, any: "" },
  proposal_sent: { label: "A proposal is sent", event: "outbound.proposal_sent", option: null, any: "" },
  proposal_opened: { label: "They open a proposal", event: "outbound.proposal_opened", option: null, any: "" },
  signed: { label: "A proposal is signed", event: "outbound.proposal_signed", option: null, any: "" },
  declined: { label: "They turn a proposal down", event: "outbound.proposal_declined", option: null, any: "" },
  course_started: { label: "They start a course", event: "outbound.course_started", option: "course", any: "Any course" },
  course_finished: { label: "They finish a course", event: "outbound.course_finished", option: "course", any: "Any course" },
  app: { label: "Another app sends them in", event: "outbound.app_in", option: "app", any: "Any app" },
  report: { label: "They open their website report", event: "outbound.report_opened", option: null, any: "" },
  manual: { label: "You add them yourself", event: null, option: null, any: "" },
};
export const SOURCES = [
  { value: "form", label: "A form or landing page" },
  { value: "booking", label: "A booking page" },
  { value: "app", label: "Another app" },
  { value: "manual", label: "Added by hand" },
] as const;

export const triggerInput = z.object({ type: z.enum(TRIGGERS), value: z.string().trim().max(80).default(""), rules: prospectRules.default([]) });
export type Trigger = z.infer<typeof triggerInput>;

type Payload = Record<string, unknown>;
/** Whether an event is the one a trigger waits for. The prospect filter is checked separately, in the database. */
export function triggerMatches(t: Trigger, type: string, payload: Payload): boolean {
  const info = TRIGGER_INFO[t.type];
  if (!info.event || info.event !== type) return false;
  const has: Record<Exclude<TriggerOption, null>, unknown> = { source: sourceOf(payload.source), form: payload.formId, tag: payload.tag, outcome: payload.outcome, link: payload.linkId, booking: payload.typeId, stage: payload.stageId, course: payload.courseId, app: payload.appId };
  if (!info.option || !t.value) return true;
  return info.option === "tag" ? String(has.tag ?? "").toLowerCase() === t.value.toLowerCase() : has[info.option] === t.value;
}
const sourceOf = (s: unknown) => (s === "manual" ? s : typeof s === "string" && /^booking/i.test(s) ? "booking" : typeof s === "string" && s.startsWith("App: ") ? "app" : "form");

// ---- Steps ----

export const STEP_TYPES = ["text", "email", "wait", "wait_reply", "if", "tag", "deal", "owner", "list", "todo", "call_back", "notify", "note", "report", "app", "stop"] as const;
export type StepType = (typeof STEP_TYPES)[number];
export type StepOf = {
  text: { body: string };
  email: { subject: string; body: string };
  wait: { minutes: number };
  wait_reply: { minutes: number; yes: Step[]; no: Step[] };
  if: { rules: ProspectRule[]; yes: Step[]; no: Step[] };
  tag: { add: string; remove: string };
  deal: { stageId: string };
  owner: { userId: string };
  list: { listId: string };
  todo: { title: string; hours: number; userId: string };
  call_back: { hours: number };
  notify: { title: string; userId: string };
  note: { body: string };
  app: { appId: string };
  report: object;
  stop: object;
};
export type Step = { [K in StepType]: { id: string; type: K } & StepOf[K] }[StepType];
export type Branching = Extract<Step, { type: "if" | "wait_reply" }>;
export const branches = (s: Step): s is Branching => s.type === "if" || s.type === "wait_reply";

export const STEP_INFO: Record<StepType, { label: string; group: "Message" | "Timing" | "Update" | "Your team" | "Other apps" }> = {
  text: { label: "Send a text", group: "Message" },
  email: { label: "Send an email", group: "Message" },
  wait: { label: "Wait", group: "Timing" },
  wait_reply: { label: "Wait for a reply", group: "Timing" },
  if: { label: "Check something", group: "Timing" },
  stop: { label: "Stop here", group: "Timing" },
  tag: { label: "Change tags", group: "Update" },
  deal: { label: "Move or add a deal", group: "Update" },
  owner: { label: "Set the owner", group: "Update" },
  list: { label: "Move to a call list", group: "Update" },
  note: { label: "Add a note", group: "Update" },
  todo: { label: "Add a to-do", group: "Your team" },
  call_back: { label: "Put in the call queue", group: "Your team" },
  notify: { label: "Alert someone", group: "Your team" },
  report: { label: "Check their website", group: "Update" },
  app: { label: "Send to Make or Zapier", group: "Other apps" },
};

const id = z.string().regex(/^[a-z0-9]{4,12}$/);
const ref = z.union([z.uuid(), z.literal("")]);
const minutes = z.number().int().min(1).max(525_600);
const hours = z.number().int().min(0).max(8760);
export const MAX_DEPTH = 4;
export const MAX_STEPS = 60;
export const stepInput: z.ZodType<Step> = z.lazy(() =>
  z.discriminatedUnion("type", [
    z.object({ id, type: z.literal("text"), body: z.string().max(1000) }),
    z.object({ id, type: z.literal("email"), subject: z.string().trim().max(200), body: z.string().max(10_000) }),
    z.object({ id, type: z.literal("wait"), minutes }),
    z.object({ id, type: z.literal("wait_reply"), minutes, yes: z.array(stepInput).max(MAX_STEPS), no: z.array(stepInput).max(MAX_STEPS) }),
    z.object({ id, type: z.literal("if"), rules: prospectRules, yes: z.array(stepInput).max(MAX_STEPS), no: z.array(stepInput).max(MAX_STEPS) }),
    z.object({ id, type: z.literal("tag"), add: z.string().max(40), remove: z.string().max(40) }),
    z.object({ id, type: z.literal("deal"), stageId: ref }),
    z.object({ id, type: z.literal("owner"), userId: ref }),
    z.object({ id, type: z.literal("list"), listId: ref }),
    z.object({ id, type: z.literal("todo"), title: z.string().trim().max(200), hours, userId: ref }),
    z.object({ id, type: z.literal("call_back"), hours }),
    z.object({ id, type: z.literal("notify"), title: z.string().trim().max(200), userId: ref }),
    z.object({ id, type: z.literal("note"), body: z.string().trim().max(2000) }),
    z.object({ id, type: z.literal("app"), appId: ref }),
    z.object({ id, type: z.literal("report") }),
    z.object({ id, type: z.literal("stop") }),
  ]),
) as unknown as z.ZodType<Step>;

export const newId = () => Math.random().toString(36).slice(2, 10).padEnd(8, "0");
export function newStep(type: StepType): Step {
  const base = { id: newId() };
  const make: { [K in StepType]: StepOf[K] } = {
    text: { body: "" }, email: { subject: "", body: "" }, wait: { minutes: 1440 }, wait_reply: { minutes: 2880, yes: [], no: [] }, if: { rules: [], yes: [], no: [] },
    tag: { add: "", remove: "" }, deal: { stageId: "" }, owner: { userId: "" }, list: { listId: "" }, todo: { title: "", hours: 24, userId: "" }, call_back: { hours: 0 }, notify: { title: "", userId: "" }, note: { body: "" }, app: { appId: "" }, report: {}, stop: {},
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
/** Where someone goes from a fork. */
export const enter = (steps: Step[], fork: Branching, yes: boolean) => (yes ? fork.yes : fork.no)[0]?.id ?? after(steps, fork.id);

// ---- Checking ----

/** What still has to be filled in before a workflow can be turned on, by step. */
export function stepProblem(s: Step): string | null {
  switch (s.type) {
    case "text":
      return s.body.trim() ? null : "Write the text";
    case "email":
      return !s.subject ? "Add a subject" : s.body.trim() ? null : "Write the email";
    case "if":
      return !s.rules.length ? "Say what to check" : !s.yes.length && !s.no.length ? "Add a step to one of the branches" : null;
    case "wait_reply":
      return s.yes.length || s.no.length ? null : "Add a step to one of the branches";
    case "tag":
      return s.add.trim() || s.remove.trim() ? null : "Choose a tag";
    case "deal":
      return s.stageId ? null : "Choose a stage";
    case "owner":
      return s.userId ? null : "Choose who";
    case "list":
      return s.listId ? null : "Choose a call list";
    case "todo":
      return s.title ? null : "Say what to do";
    case "notify":
      return s.title ? null : "Write the alert";
    case "note":
      return s.body ? null : "Write the note";
    case "app":
      return s.appId ? null : "Choose an app";
    default:
      return null;
  }
}

export function workflowProblem(steps: Step[]): string | null {
  const all = flat(steps);
  if (!all.length) return "Add at least one step";
  if (all.length > MAX_STEPS) return `Use up to ${MAX_STEPS} steps`;
  if (depth(steps) > MAX_DEPTH) return "Too many branches inside branches. Split it into two workflows";
  if (new Set(all.map((s) => s.id)).size !== all.length) return "Two steps have the same id. Remove one and add it again";
  const bad = all.find(stepProblem);
  return bad ? `${STEP_INFO[bad.type].label}: ${stepProblem(bad)!.toLowerCase()}` : null;
}

export const waitLabel = (m: number) => {
  const [n, unit] = m % 1440 === 0 ? [m / 1440, "day"] : m % 60 === 0 ? [m / 60, "hour"] : [m, "minute"];
  return `${n} ${unit}${n === 1 ? "" : "s"}`;
};

// ---- Ready-made ----

export type Recipe = { key: string; name: string; what: string; trigger: Trigger; stopOnReply: boolean; stopOnBooked: boolean; steps: () => Step[] };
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
    what: "Three days after a deal is added, checks that it's still open and puts a follow-up on your list.",
    trigger: on("deal_added"),
    stopOnReply: true,
    stopOnBooked: true,
    steps: () => [step("wait", { minutes: 4320 }), step("if", { rules: [{ field: "openDeal", op: "yes", value: "" }], yes: [step("todo", { title: "Follow up on this deal", hours: 4 }), step("call_back", { hours: 0 })], no: [] })],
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
    key: "won",
    name: "Welcome a new client",
    what: "Tags them, sends a welcome email and reminds you to check in after two weeks.",
    trigger: on("won"),
    stopOnReply: false,
    stopOnBooked: false,
    steps: () => [step("tag", { add: "client" }), step("email", { subject: "Welcome to {{my_company}}", body: "Hi {{first_name}},\n\nThanks for choosing us. I'll be in touch shortly with next steps. If anything comes up before then, reply here or call {{my_phone}}.\n\n{{my_name}}" }), step("wait", { minutes: 20_160 }), step("todo", { title: "Check in with this client", hours: 24 })],
  },
];
