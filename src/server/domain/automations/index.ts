import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, ne } from "drizzle-orm";
import { automationRuns, automations, automationVersions, memberships, user } from "@/server/db/schema";
import { ensureAutomations } from "@/server/automations/engine";
import { RECIPE, renderTemplate, type RecipeKey } from "@/lib/automation-recipes";
import { isEveryone, normalizeAudience } from "@/lib/automation-audience";
import { SERVICE_TRADES } from "@/lib/industries";
import { flowProblems, legacyFlow, SAMPLE_VALUES, STEP_TYPES, TEAM_GROUPS, type Flow, type SendMessage } from "@/lib/automation-flow";
import { sendSms } from "../inbox";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { escapeHtml } from "@/lib/html";
import { defineCommand, query, type CommandContext } from "../_core/command";
import type { Tx } from "@/server/db/client";
type Emit = CommandContext["emit"];
import type { Actor } from "../_core/actor";
import { invalid as validation, notFound } from "../_core/errors";

export async function listAutomations(actor: Actor) {
  await ensureAutomations(actor.organizationId);
  return query(actor, "automations.view", (tx) => tx.select().from(automations).where(eq(automations.organizationId, actor.organizationId)).orderBy(asc(automations.createdAt)));
}

/** The live version of each automation, with how many versions it has. */
export async function liveFlows(actor: Actor) {
  return query(actor, "automations.view", async (tx) => {
    const rows = await tx.select({ v: automationVersions, active: automations.activeVersionId }).from(automationVersions).innerJoin(automations, eq(automations.id, automationVersions.automationId)).where(eq(automations.organizationId, actor.organizationId));
    const out = new Map<string, { name: string; flow: Flow; count: number }>();
    for (const { v, active } of rows) {
      const cur = out.get(v.automationId);
      const count = (cur?.count ?? 0) + 1;
      if (v.id === active) out.set(v.automationId, { name: v.name, flow: v.flow, count });
      else if (cur) cur.count = count;
      else out.set(v.automationId, { name: "", flow: { start: null, steps: [] }, count });
    }
    return out;
  });
}

export async function listAutomationRuns(actor: Actor, f: { automationId?: string; limit?: number } = {}) {
  return query(actor, "automations.view", (tx) =>
    tx
      .select({ run: automationRuns, recipe: automations.recipe, name: automations.name })
      .from(automationRuns)
      .innerJoin(automations, eq(automations.id, automationRuns.automationId))
      .where(and(eq(automationRuns.organizationId, actor.organizationId), f.automationId ? eq(automationRuns.automationId, f.automationId) : undefined))
      .orderBy(desc(automationRuns.dueAt))
      .limit(f.limit ?? 100),
  );
}

const messageSchema = z.object({
  sms: z.object({ on: z.boolean(), body: z.string().max(600) }),
  email: z.object({ on: z.boolean(), subject: z.string().max(200), body: z.string().max(5000) }),
  emailIfNoText: z.boolean(),
});
const CONFIG = {
  send_message: messageSchema,
  notify_admin: z.object({ title: z.string().max(200), body: z.string().max(1000) }),
  create_task: z.object({ title: z.string().max(200), assigneeId: z.uuid().nullable(), dueInHours: z.number().min(0).max(720) }),
  notify_team: z.object({ group: z.enum(TEAM_GROUPS.map((g) => g.key) as [string, ...string[]]), title: z.string().max(200), body: z.string().max(1000) }),
  delay: z.object({ minutes: z.number().int().min(1).max(60 * 24 * 60) }),
  wait_reply: z.object({ hours: z.number().min(1).max(720) }),
};
const flowSchema = z
  .object({
    start: z.string().max(40).nullable(),
    steps: z
      .array(z.object({ id: z.string().min(1).max(40), type: z.enum(STEP_TYPES), x: z.number().min(-20000).max(20000), y: z.number().min(-20000).max(20000), next: z.string().max(40).nullable(), config: z.unknown() }))
      .max(30, "Up to 30 steps"),
  })
  .superRefine((f, ctx) => {
    for (const s of f.steps) {
      const r = CONFIG[s.type].safeParse(s.config);
      if (!r.success) ctx.addIssue({ code: "custom", message: `A ${s.type.replace("_", " ")} step isn't filled in properly.` });
    }
  });

/** One automation with its versions, for the builder. */
export async function getAutomation(actor: Actor, id: string) {
  await ensureAutomations(actor.organizationId);
  return query(actor, "automations.view", async (tx) => {
    const [a] = await tx.select().from(automations).where(and(eq(automations.id, id), eq(automations.organizationId, actor.organizationId)));
    if (!a) return null;
    const versions = await tx.select().from(automationVersions).where(eq(automationVersions.automationId, a.id)).orderBy(asc(automationVersions.createdAt));
    return { a, versions };
  });
}

/** Keeps the old one-message columns (used by the list and older code) matching the live version's first message. */
async function syncLegacy(tx: Tx, a: typeof automations.$inferSelect, flow: Flow) {
  const m = flow.steps.find((s) => s.type === "send_message")?.config as SendMessage | undefined;
  if (!m) return;
  const channel = m.sms.on && m.email.on ? "sms_then_email" : m.email.on ? "email" : "sms";
  await tx.update(automations).set({ channel, smsTemplate: m.sms.body || null, emailSubject: m.email.subject || null, emailTemplate: m.email.body || null }).where(eq(automations.id, a.id));
}

/** Saves the builder: the trigger (on/off and timing) and the version being edited, in one go. */
export const saveAutomationFlow = defineCommand({
  name: "automations.saveFlow",
  permission: "automations.manage",
  input: z.object({
    automationId: z.uuid(),
    trigger: z.object({ enabled: z.boolean(), hours: z.coerce.number().min(0).max(24 * 60) }).nullable(),
    version: z.object({ id: z.uuid().nullable(), name: z.string().trim().min(1, "Name the version").max(60), flow: flowSchema }).nullable(),
  }),
  run: async ({ tx, actor, emit }, input) => {
    const [a] = await tx.select().from(automations).where(and(eq(automations.id, input.automationId), eq(automations.organizationId, actor.organizationId)));
    if (!a) throw notFound("Automation");
    let versionId: string | null = null;
    if (input.version) {
      const flow = input.version.flow as Flow;
      const problems = flowProblems(flow);
      if (problems.length) throw validation(problems[0]);
      const clash = await tx
        .select({ id: automationVersions.id })
        .from(automationVersions)
        .where(and(eq(automationVersions.automationId, a.id), eq(automationVersions.name, input.version.name), input.version.id ? ne(automationVersions.id, input.version.id) : undefined));
      if (clash.length) throw validation(`There's already a version called ${input.version.name}.`);
      if (input.version.id) {
        const [v] = await tx.update(automationVersions).set({ name: input.version.name, flow, updatedAt: new Date() }).where(and(eq(automationVersions.id, input.version.id), eq(automationVersions.automationId, a.id))).returning({ id: automationVersions.id });
        if (!v) throw notFound("Version");
        versionId = v.id;
      } else {
        const [v] = await tx.insert(automationVersions).values({ organizationId: actor.organizationId, automationId: a.id, name: input.version.name, flow }).returning({ id: automationVersions.id });
        versionId = v.id;
      }
      if (!a.activeVersionId) await tx.update(automations).set({ activeVersionId: versionId }).where(eq(automations.id, a.id));
      if ((a.activeVersionId ?? versionId) === versionId) await syncLegacy(tx, a, flow);
    }
    if (input.trigger) await setTrigger(tx, emit, a, input.trigger);
    return { versionId };
  },
});

async function setTrigger(tx: Tx, emit: Emit, a: typeof automations.$inferSelect, t: { enabled: boolean; hours: number }) {
  const recipe = RECIPE[a.recipe as RecipeKey];
  const minutes = Math.round(t.hours * 60) * (recipe.timing === "before" ? -1 : 1);
  await tx.update(automations).set({ enabled: t.enabled, offsetMinutes: minutes }).where(eq(automations.id, a.id));
  // Turning it off cancels anything still waiting.
  if (!t.enabled) await tx.update(automationRuns).set({ status: "cancelled", detail: "Automation was turned off", executedAt: new Date() }).where(and(eq(automationRuns.automationId, a.id), eq(automationRuns.status, "scheduled")));
  if (t.enabled !== a.enabled) await emit({ type: t.enabled ? "automation.enabled" : "automation.disabled", entityType: "automation", entityId: a.id, payload: { recipe: a.recipe } });
}

/** Just the on/off switch, from the list. */
export const toggleAutomation = defineCommand({
  name: "automations.toggle",
  permission: "automations.manage",
  input: z.object({ id: z.uuid(), enabled: z.boolean() }),
  run: async ({ tx, actor, emit }, input) => {
    const [a] = await tx.select().from(automations).where(and(eq(automations.id, input.id), eq(automations.organizationId, actor.organizationId)));
    if (!a) throw notFound("Automation");
    await setTrigger(tx, emit, a, { enabled: input.enabled, hours: Math.abs(a.offsetMinutes) / 60 });
  },
});

export const activateVersion = defineCommand({
  name: "automations.activateVersion",
  permission: "automations.manage",
  input: z.object({ automationId: z.uuid(), versionId: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [row] = await tx
      .select({ a: automations, v: automationVersions })
      .from(automationVersions)
      .innerJoin(automations, eq(automations.id, automationVersions.automationId))
      .where(and(eq(automationVersions.id, input.versionId), eq(automations.id, input.automationId), eq(automations.organizationId, actor.organizationId)));
    if (!row) throw notFound("Version");
    const problems = flowProblems(row.v.flow);
    if (problems.length) throw validation(`Fix this version first: ${problems[0]}`);
    await tx.update(automations).set({ activeVersionId: row.v.id }).where(eq(automations.id, row.a.id));
    await syncLegacy(tx, row.a, row.v.flow);
  },
});

export const deleteVersion = defineCommand({
  name: "automations.deleteVersion",
  permission: "automations.manage",
  input: z.object({ automationId: z.uuid(), versionId: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [a] = await tx.select().from(automations).where(and(eq(automations.id, input.automationId), eq(automations.organizationId, actor.organizationId)));
    if (!a) throw notFound("Automation");
    if (a.activeVersionId === input.versionId) throw validation("That's the live version. Make another version live first.");
    // Runs already under way on it finish on the version they started with, so it's only hidden from them if gone: cancel them.
    await tx.update(automationRuns).set({ status: "cancelled", detail: "Its version was deleted", executedAt: new Date() }).where(and(eq(automationRuns.versionId, input.versionId), eq(automationRuns.status, "scheduled")));
    await tx.delete(automationVersions).where(and(eq(automationVersions.id, input.versionId), eq(automationVersions.automationId, a.id)));
  },
});

/** Sends a step's message to the person editing it, filled with sample details. */
export async function sendTest(actor: Actor, automationId: string, raw: SendMessage) {
  const m = messageSchema.safeParse(raw);
  if (!m.success) return { ok: false as const, message: "Check the message" };
  const found = await getAutomation(actor, automationId);
  if (!found) return { ok: false as const, message: "Automation not found" };
  const me = await query(actor, "automations.manage", async (tx) => {
    const [r] = await tx.select({ email: user.email, phone: memberships.phone }).from(memberships).innerJoin(user, eq(user.id, memberships.userId)).where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.userId, actor.userId!)));
    return r;
  });
  const vars = { ...SAMPLE_VALUES, company: actor.organizationName };
  const done: string[] = [];
  const problems: string[] = [];
  if (m.data.sms.on && m.data.sms.body.trim()) {
    if (!me?.phone) problems.push("add your mobile number to your profile to get test texts");
    else {
      const r = await sendSms(actor, { phone: me.phone, body: `[Test] ${renderTemplate(m.data.sms.body, vars)}`, category: "automation.test" });
      if (r.ok && (r.data.status === "sent" || r.data.status === "queued")) done.push("a text");
      else problems.push(`text: ${r.ok ? (r.data.error ?? r.data.status) : r.error.message}`);
    }
  }
  if (m.data.email.on && m.data.email.body.trim() && me?.email) {
    const subject = `[Test] ${renderTemplate(m.data.email.subject || found.a.name, vars)}`;
    const body = renderTemplate(m.data.email.body, vars);
    const r = await sendEmail({
      organizationId: actor.organizationId,
      to: me.email,
      subject,
      category: "automation.test",
      html: emailLayout({ businessName: actor.organizationName, heading: subject, bodyHtml: body.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("") }),
      text: body,
    });
    if (r.status === "sent") done.push("an email");
    else problems.push(`email: ${r.error ?? r.status}`);
  }
  if (done.length) return { ok: true as const, message: `Sent you ${done.join(" and ")}${problems.length ? `. Not sent: ${problems.join("; ")}` : ""}.` };
  return { ok: false as const, message: problems.length ? `Not sent: ${problems.join("; ")}` : "Nothing to send" };
}

export const updateAutomation = defineCommand({
  name: "automations.update",
  permission: "automations.manage",
  input: z.object({
    id: z.uuid(),
    enabled: z.boolean(),
    /** Hours, always positive in the form; stored negative for "before" recipes. */
    hours: z.coerce.number().min(0).max(24 * 60),
    channel: z.enum(["sms", "email", "sms_then_email"]),
    smsTemplate: z.string().trim().max(600).optional().transform((v) => v || null),
    emailSubject: z.string().trim().max(200).optional().transform((v) => v || null),
    emailTemplate: z.string().trim().max(5000).optional().transform((v) => v || null),
  }),
  run: async ({ tx, actor, emit }, input) => {
    const [a] = await tx.select().from(automations).where(and(eq(automations.id, input.id), eq(automations.organizationId, actor.organizationId)));
    if (!a) throw notFound("Automation");
    const recipe = RECIPE[a.recipe as RecipeKey];
    const minutes = Math.round(input.hours * 60) * (recipe.timing === "before" ? -1 : 1);
    await tx.update(automations).set({ enabled: input.enabled, offsetMinutes: minutes, channel: input.channel, smsTemplate: input.smsTemplate, emailSubject: input.emailSubject, emailTemplate: input.emailTemplate }).where(eq(automations.id, a.id));
    // The live version's first message follows these settings, so the engine sends what was just saved.
    const [v] = a.activeVersionId ? await tx.select().from(automationVersions).where(eq(automationVersions.id, a.activeVersionId)) : [];
    const legacy = legacyFlow({ channel: input.channel, smsTemplate: input.smsTemplate ?? a.smsTemplate, emailSubject: input.emailSubject ?? a.emailSubject, emailTemplate: input.emailTemplate ?? a.emailTemplate });
    if (v) {
      const i = v.flow.steps.findIndex((s) => s.type === "send_message");
      const flow: Flow = i < 0 ? legacy : { ...v.flow, steps: v.flow.steps.map((s, k) => (k === i ? { ...s, config: legacy.steps[0].config } : s)) };
      await tx.update(automationVersions).set({ flow, updatedAt: new Date() }).where(eq(automationVersions.id, v.id));
    } else {
      const [nv] = await tx.insert(automationVersions).values({ organizationId: actor.organizationId, automationId: a.id, name: "Version 1", flow: legacy }).onConflictDoNothing().returning({ id: automationVersions.id });
      if (nv) await tx.update(automations).set({ activeVersionId: nv.id }).where(eq(automations.id, a.id));
    }
    // Turning it off cancels anything still waiting.
    if (!input.enabled) await tx.update(automationRuns).set({ status: "cancelled", detail: "Automation was turned off", executedAt: new Date() }).where(and(eq(automationRuns.automationId, a.id), eq(automationRuns.status, "scheduled")));
    await emit({ type: input.enabled ? "automation.enabled" : "automation.disabled", entityType: "automation", entityId: a.id, payload: { recipe: a.recipe } });
  },
});

export const cancelRun = defineCommand({
  name: "automations.cancelRun",
  permission: "automations.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    await tx.update(automationRuns).set({ status: "cancelled", detail: `Cancelled by ${actor.userName}`, executedAt: new Date() }).where(and(eq(automationRuns.id, input.id), eq(automationRuns.organizationId, actor.organizationId), eq(automationRuns.status, "scheduled")));
  },
});

/** Who an automation is for. Anything already waiting is checked again when it's due, so a change takes effect at once. */
export const setAutomationAudience = defineCommand({
  name: "automations.setAudience",
  permission: "automations.manage",
  input: z.object({ id: z.uuid(), trades: z.array(z.enum(SERVICE_TRADES)).max(SERVICE_TRADES.length), plan: z.enum(["any", "plan", "one_time"]) }),
  run: async ({ tx, actor, emit }, input) => {
    const [a] = await tx.select({ id: automations.id, recipe: automations.recipe }).from(automations).where(and(eq(automations.id, input.id), eq(automations.organizationId, actor.organizationId)));
    if (!a) throw notFound("Automation");
    if (a.recipe === "new_lead_reply") throw validation("This one answers new leads, which don't have a trade or a plan yet.");
    const aud = normalizeAudience({ trades: input.trades, plan: input.plan });
    await tx.update(automations).set({ audience: isEveryone(aud) ? null : aud }).where(eq(automations.id, a.id));
    await emit({ type: "automation.audience_changed", entityType: "automation", entityId: a.id, payload: { recipe: a.recipe, trades: aud.trades, plan: aud.plan } });
  },
});
