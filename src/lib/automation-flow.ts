/**
 * An automation version is a chain of steps drawn on a canvas. The trigger ("When this happens") points at the first
 * step; each step has one line in and one line out. Shared by the builder (browser) and the engine (server).
 */
export const STEP_TYPES = ["send_message", "notify_admin", "create_task", "notify_team", "delay", "wait_reply"] as const;
export type StepType = (typeof STEP_TYPES)[number];

export type SendMessage = { sms: { on: boolean; body: string }; email: { on: boolean; subject: string; body: string }; /** Email only when the text can't go out (no mobile, opted out). */ emailIfNoText: boolean };
export type StepConfig = {
  send_message: SendMessage;
  notify_admin: { title: string; body: string };
  create_task: { title: string; assigneeId: string | null; dueInHours: number };
  notify_team: { group: "everyone" | "office" | "technician" | "sales"; title: string; body: string };
  delay: { minutes: number };
  wait_reply: { hours: number };
};
export type Step<T extends StepType = StepType> = { id: string; type: T; x: number; y: number; next: string | null; config: StepConfig[T] };
export type Flow = { start: string | null; steps: Step[] };

export const STEP_INFO: Record<StepType, { label: string; hint: string }> = {
  send_message: { label: "Send message", hint: "Text, email, or both" },
  notify_admin: { label: "Notify admin", hint: "Alert owners and admins" },
  create_task: { label: "Create task", hint: "A to-do for a team member" },
  notify_team: { label: "Notify team", hint: "Alert everyone in a group" },
  delay: { label: "Wait", hint: "Pause for a set time" },
  wait_reply: { label: "Stop if they reply", hint: "Wait, then end if they texted back" },
};

export const TEAM_GROUPS: { key: StepConfig["notify_team"]["group"]; label: string }[] = [
  { key: "everyone", label: "Everyone" },
  { key: "office", label: "Office" },
  { key: "technician", label: "Technicians" },
  { key: "sales", label: "Sales reps" },
];

export const NODE_W = 280;
export const NODE_H = 76;
export const GAP_Y = 64;

export function defaultConfig<T extends StepType>(type: T, name = "this"): StepConfig[T] {
  const c: { [K in StepType]: StepConfig[K] } = {
    send_message: { sms: { on: true, body: "Hi {first_name}, " }, email: { on: false, subject: `${name} from {company}`, body: "Hi {first_name},\n\n\n\n{company}" }, emailIfNoText: true },
    notify_admin: { title: `${name}: needs a look`, body: "" },
    create_task: { title: "Follow up with {first_name}", assigneeId: null, dueInHours: 24 },
    notify_team: { group: "office", title: `${name}`, body: "" },
    delay: { minutes: 60 },
    wait_reply: { hours: 24 },
  };
  return c[type];
}

/** The steps in run order, following `next` from the start. Stops at a loop. */
export function chain(flow: Flow): Step[] {
  const byId = new Map(flow.steps.map((s) => [s.id, s]));
  const out: Step[] = [];
  const seen = new Set<string>();
  let cur = flow.start ? byId.get(flow.start) : undefined;
  while (cur && !seen.has(cur.id)) {
    out.push(cur);
    seen.add(cur.id);
    cur = cur.next ? byId.get(cur.next) : undefined;
  }
  return out;
}

/** Problems that would stop a version from being saved, in plain words. */
export function flowProblems(flow: Flow): string[] {
  const p: string[] = [];
  const ids = new Set(flow.steps.map((s) => s.id));
  if (!flow.steps.length) p.push("Add at least one step.");
  if (flow.start && !ids.has(flow.start)) p.push("The trigger points at a step that no longer exists.");
  const run = chain(flow);
  const last = run.at(-1);
  if (last?.next && run.some((s) => s.id === last.next)) p.push("The steps loop back on themselves. Remove one of the lines.");
  const loose = flow.steps.filter((s) => !run.includes(s));
  if (loose.length) p.push(`${loose.length === 1 ? "One step isn't" : `${loose.length} steps aren't`} connected. Connect or delete ${loose.length === 1 ? "it" : "them"}.`);
  for (const s of run) {
    if (s.type === "send_message") {
      const c = s.config as SendMessage;
      if (!c.sms.on && !c.email.on) p.push("A Send message step has both text and email turned off.");
      if (c.sms.on && !c.sms.body.trim()) p.push("A Send message step has an empty text.");
      if (c.email.on && (!c.email.body.trim() || !c.email.subject.trim())) p.push("A Send message step needs an email subject and body.");
    }
    if (s.type === "create_task" && !(s.config as StepConfig["create_task"]).title.trim()) p.push("A Create task step needs a title.");
    if ((s.type === "notify_admin" || s.type === "notify_team") && !(s.config as { title: string }).title.trim()) p.push(`A ${STEP_INFO[s.type].label} step needs a title.`);
  }
  return [...new Set(p)];
}

/** Version 1 for an automation made before the builder existed: one Send message step from its old settings. */
export function legacyFlow(a: { channel: string; smsTemplate: string | null; emailSubject: string | null; emailTemplate: string | null }): Flow {
  const sms = a.channel === "sms" || a.channel === "sms_then_email";
  const email = a.channel === "email" || a.channel === "sms_then_email";
  const step: Step<"send_message"> = {
    id: "s1",
    type: "send_message",
    x: 0,
    y: NODE_H + GAP_Y,
    next: null,
    config: { sms: { on: sms, body: a.smsTemplate ?? "" }, email: { on: email, subject: a.emailSubject ?? "", body: a.emailTemplate ?? "" }, emailIfNoText: a.channel === "sms_then_email" },
  };
  return { start: "s1", steps: [step] };
}

export const durationLabel = (minutes: number) =>
  minutes % 1440 === 0 ? `${minutes / 1440} day${minutes === 1440 ? "" : "s"}` : minutes % 60 === 0 ? `${minutes / 60} hour${minutes === 60 ? "" : "s"}` : `${minutes} min`;

/** One line under the step's name on the canvas. */
export function stepSummary(s: Step): string {
  switch (s.type) {
    case "send_message": {
      const c = s.config as SendMessage;
      const how = c.sms.on && c.email.on ? (c.emailIfNoText ? "Text, else email" : "Text + email") : c.sms.on ? "Text" : c.email.on ? "Email" : "Nothing on";
      const body = (c.sms.on ? c.sms.body : c.email.body).replace(/\s+/g, " ").trim();
      return body ? `${how} · ${body}` : how;
    }
    case "notify_admin":
      return (s.config as StepConfig["notify_admin"]).title || "Alert owners and admins";
    case "create_task":
      return (s.config as StepConfig["create_task"]).title || "New task";
    case "notify_team": {
      const c = s.config as StepConfig["notify_team"];
      return `${TEAM_GROUPS.find((g) => g.key === c.group)?.label ?? "Team"} · ${c.title}`;
    }
    case "delay":
      return `For ${durationLabel((s.config as StepConfig["delay"]).minutes)}`;
    case "wait_reply":
      return `Check after ${durationLabel((s.config as StepConfig["wait_reply"]).hours * 60)}`;
  }
}

/** Walks from a step past any Wait steps. Returns the next step that does something and how long until it's due. */
export function advance(flow: Flow, fromId: string | null): { step: Step; minutes: number } | null {
  const byId = new Map(flow.steps.map((s) => [s.id, s]));
  let minutes = 0;
  const seen = new Set<string>();
  let cur = fromId ? byId.get(fromId) : undefined;
  while (cur && !seen.has(cur.id)) {
    seen.add(cur.id);
    if (cur.type === "delay") {
      minutes += (cur.config as StepConfig["delay"]).minutes;
      cur = cur.next ? byId.get(cur.next) : undefined;
      continue;
    }
    if (cur.type === "wait_reply") minutes += (cur.config as StepConfig["wait_reply"]).hours * 60;
    return { step: cur, minutes };
  }
  return null;
}

/** Stand-in values for previews and test messages. */
export const SAMPLE_VALUES: Record<string, string> = {
  first_name: "Sam",
  job_date: "Friday, June 6",
  job_time: "9:00 AM",
  address: "12 Queen St, Charlottetown",
  job_number: "1042",
  review_link: "https://g.page/r/your-business/review",
  invoice_number: "1007",
  balance: "$240.00",
  due_date: "2026-06-01",
  invoice_link: "https://squall.app/i/example",
  estimate_number: "2015",
  total: "$480.00",
  estimate_link: "https://squall.app/e/example",
};
