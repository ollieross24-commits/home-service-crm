import { SNOW_JOB_TITLE } from "@/lib/snow";
import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { addDays, addMinutes } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { systemDb } from "@/server/db/client";
import { addresses, automationRuns, automations, automationVersions, customers, estimates, invoices, jobs, leads, memberships, organizations, roles, tasks } from "@/server/db/schema";
import { systemActor } from "@/server/domain/_core/actor";
import { sendSms } from "@/server/domain/inbox";
import { estimatePublicUrl } from "@/server/domain/estimates";
import { invoicePublicUrl } from "@/server/domain/invoices";
import { sendEmail } from "@/server/integrations/email";
import { unsubscribeUrl } from "@/server/domain/marketing";
import { reviewLinkForJob } from "@/server/domain/reviews";
import { emailLayout } from "@/server/integrations/email/templates";
import { escapeHtml } from "@/lib/html";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";
import { RECIPE, RECIPES, renderTemplate, type RecipeKey } from "@/lib/automation-recipes";
import { advance, legacyFlow, STEP_INFO, type Flow, type SendMessage, type Step, type StepConfig } from "@/lib/automation-flow";
import { notifyUsers } from "@/server/domain/notifications";
import { inAudience, isEveryone, normalizeAudience, tradeOfName, tradesOf, type AudienceFacts } from "@/lib/automation-audience";
import { estimateItems, invoiceItems, jobItems, lightInstalls } from "@/server/db/schema";
import { or } from "drizzle-orm";

type Automation = typeof automations.$inferSelect;
type Org = typeof organizations.$inferSelect;

/** Creates the (disabled) automation rows for any recipe a business doesn't have yet. */
export async function ensureAutomations(organizationId: string) {
  const db = systemDb();
  const have = await db.select({ recipe: automations.recipe }).from(automations).where(eq(automations.organizationId, organizationId));
  const missing = RECIPES.filter((r) => !have.some((h) => h.recipe === r.key));
  if (missing.length)
    await db
      .insert(automations)
      .values(missing.map((r) => ({ organizationId, recipe: r.key, name: r.name, enabled: false, offsetMinutes: r.defaultOffsetMinutes, channel: r.defaultChannel, smsTemplate: r.sms, emailSubject: r.emailSubject, emailTemplate: r.email })))
      .onConflictDoNothing();
  await ensureVersions(organizationId);
}

/** Automations made before the builder get a "Version 1" holding their old message, and it goes live. */
export async function ensureVersions(organizationId: string) {
  const db = systemDb();
  const bare = await db.select().from(automations).where(and(eq(automations.organizationId, organizationId), isNull(automations.activeVersionId)));
  for (const a of bare) {
    await db.insert(automationVersions).values({ organizationId, automationId: a.id, name: "Version 1", flow: legacyFlow(a) }).onConflictDoNothing();
    const [v] = await db.select({ id: automationVersions.id }).from(automationVersions).where(and(eq(automationVersions.automationId, a.id), eq(automationVersions.name, "Version 1")));
    if (v) await db.update(automations).set({ activeVersionId: v.id }).where(and(eq(automations.id, a.id), isNull(automations.activeVersionId)));
  }
}

async function enabled(organizationId: string, recipe: RecipeKey) {
  const [a] = await systemDb().select().from(automations).where(and(eq(automations.organizationId, organizationId), eq(automations.recipe, recipe), eq(automations.enabled, true)));
  return a ?? null;
}

/** The trades and plan-or-not of a job, invoice or estimate, for the audience an automation is limited to. */
async function audienceFacts(entityType: string, entityId: string, organizationId: string): Promise<AudienceFacts | null> {
  const db = systemDb();
  const [org] = await db.select({ industries: organizations.industries }).from(organizations).where(eq(organizations.id, organizationId));
  const mine = tradesOf(org?.industries);
  let names: string[] = [];
  let isPlan = false;
  let jobId: string | null = null;
  let titleSnow = false;
  if (entityType === "job") {
    const [j] = await db.select({ id: jobs.id, title: jobs.title, visit: jobs.servicePlanVisitId }).from(jobs).where(eq(jobs.id, entityId));
    if (!j) return null;
    jobId = j.id;
    isPlan = !!j.visit;
    titleSnow = j.title === SNOW_JOB_TITLE;
  } else if (entityType === "invoice") {
    const [i] = await db.select({ jobId: invoices.jobId, plan: invoices.servicePlanId }).from(invoices).where(eq(invoices.id, entityId));
    if (!i) return null;
    isPlan = !!i.plan;
    jobId = i.jobId;
    if (jobId) {
      const [j] = await db.select({ title: jobs.title, visit: jobs.servicePlanVisitId }).from(jobs).where(eq(jobs.id, jobId));
      isPlan = isPlan || !!j?.visit;
      titleSnow = j?.title === SNOW_JOB_TITLE;
    }
    names = (await db.select({ n: invoiceItems.name }).from(invoiceItems).where(eq(invoiceItems.invoiceId, entityId))).map((r) => r.n);
  } else if (entityType === "estimate") {
    names = (await db.select({ n: estimateItems.name }).from(estimateItems).where(eq(estimateItems.estimateId, entityId))).map((r) => r.n);
  } else return null;
  if (jobId && !names.length) names = (await db.select({ n: jobItems.name }).from(jobItems).where(eq(jobItems.jobId, jobId))).map((r) => r.n);
  const found = new Set(names.map(tradeOfName).filter((t): t is NonNullable<ReturnType<typeof tradeOfName>> => !!t));
  if (titleSnow) found.add("snow_clearing");
  if (jobId) {
    const [li] = await db.select({ id: lightInstalls.id }).from(lightInstalls).where(or(eq(lightInstalls.installJobId, jobId), eq(lightInstalls.takedownJobId, jobId))).limit(1);
    if (li) found.add("holiday_lighting");
  }
  // A line with an unusual name in a one-trade business can only be that trade.
  if (!found.size && mine.length === 1) found.add(mine[0]);
  return { trades: [...found], isPlan };
}

/** Whether this automation is meant for this job, invoice or estimate. Leads and anything unrestricted always pass. */
async function audienceOk(a: Automation, entityType: string, entityId: string): Promise<{ ok: boolean; why?: string }> {
  const aud = normalizeAudience(a.audience);
  if (isEveryone(aud) || !["job", "invoice", "estimate"].includes(entityType)) return { ok: true };
  const facts = await audienceFacts(entityType, entityId, a.organizationId);
  return facts ? inAudience(aud, facts) : { ok: true };
}

async function schedule(a: Automation, entityType: string, entityId: string, dedupeKey: string, dueAt: Date) {
  if (!(await audienceOk(a, entityType, entityId)).ok) return false;
  const [r] = await systemDb().insert(automationRuns).values({ organizationId: a.organizationId, automationId: a.id, entityType, entityId, dedupeKey, dueAt, versionId: a.activeVersionId }).onConflictDoNothing().returning({ id: automationRuns.id });
  return !!r;
}

const EVENT_RECIPES: Record<string, { recipe: RecipeKey; entityType: string }> = {
  "job.completed": { recipe: "review_request", entityType: "job" },
  "estimate.sent": { recipe: "estimate_follow_up", entityType: "estimate" },
  "lead.created": { recipe: "new_lead_reply", entityType: "lead" },
};
export const AUTOMATION_EVENT_TYPES = Object.keys(EVENT_RECIPES);

/** Called for each domain event: plans a run if an enabled automation listens for it. */
export async function scheduleFromEvent(e: { organizationId: string; type: string; entityId: string | null; occurredAt: Date | string; actorUserId: string | null }) {
  const map = EVENT_RECIPES[e.type];
  if (!map || !e.entityId) return "skipped" as const;
  // Only leads that came in by themselves (website form), not ones staff typed in.
  if (map.recipe === "new_lead_reply" && e.actorUserId) return "skipped" as const;
  // "Speed to lead" (Settings -> Lead response) answers the same leads within minutes; this older automation only runs on the daily sweep, so never both.
  if (map.recipe === "new_lead_reply") {
    const [o] = await systemDb().select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, e.organizationId));
    if (o?.settings.leadResponse?.speed?.enabled) return "skipped" as const;
    // Somebody in the website chat is already being answered there.
    const [l] = await systemDb().select({ from: leads.utmSource }).from(leads).where(eq(leads.id, e.entityId));
    if (l?.from === "website-chat") return "skipped" as const;
  }
  const a = await enabled(e.organizationId, map.recipe);
  if (!a) return "skipped" as const;
  // A storm run makes a job per property: no review request after every shovelled walk.
  if (map.entityType === "job") {
    const [j] = await systemDb().select({ title: jobs.title }).from(jobs).where(eq(jobs.id, e.entityId));
    if (j?.title === SNOW_JOB_TITLE) return "skipped" as const;
  }
  const at = new Date(e.occurredAt);
  if (Date.now() - at.getTime() > 2 * 86400_000) return "skipped" as const;
  await schedule(a, map.entityType, e.entityId, `${map.entityType}:${e.entityId}`, addMinutes(at, a.offsetMinutes));
}

/** Plans date-based runs: reminders before scheduled jobs and reminders after invoice due dates. */
export async function scheduleTimeBased(organizationId: string, now = new Date()) {
  const db = systemDb();
  let planned = 0;
  const reminder = await enabled(organizationId, "appointment_reminder");
  if (reminder) {
    const lead = -reminder.offsetMinutes;
    const upcoming = await db
      .select({ id: jobs.id, startsAt: jobs.startsAt })
      .from(jobs)
      .where(and(eq(jobs.organizationId, organizationId), inArray(jobs.status, ["scheduled", "rescheduled"]), isNull(jobs.deletedAt), sql`${jobs.title} is distinct from ${SNOW_JOB_TITLE}`, sql`not exists (select 1 from service_plan_visits spv join service_plans sp on sp.id = spv.plan_id where spv.id = ${jobs.servicePlanVisitId} and sp.status <> 'active')`, gte(jobs.startsAt, addMinutes(now, 60)), lte(jobs.startsAt, addMinutes(now, lead + 24 * 60))));
    for (const j of upcoming) {
      const due = addMinutes(j.startsAt!, -lead);
      if (await schedule(reminder, "job", j.id, `job:${j.id}:${j.startsAt!.toISOString()}`, due < now ? now : due)) planned++;
    }
  }
  const overdue = await enabled(organizationId, "invoice_overdue");
  if (overdue) {
    const [org] = await db.select().from(organizations).where(eq(organizations.id, organizationId));
    const rows = await db
      .select({ id: invoices.id, dueDate: invoices.dueDate })
      .from(invoices)
      .where(and(eq(invoices.organizationId, organizationId), inArray(invoices.status, ["open", "partially_paid"]), sql`${invoices.dueDate} is not null`, gte(invoices.dueDate, fmtTz(addDays(now, -30), org.timezone, "yyyy-MM-dd"))));
    for (const i of rows) {
      const due = addMinutes(new Date(new TZDate(`${i.dueDate}T10:00:00`, org.timezone).getTime()), overdue.offsetMinutes);
      if (due > now || now.getTime() - due.getTime() > 7 * 86400_000) continue;
      if (await schedule(overdue, "invoice", i.id, `invoice:${i.id}:${i.dueDate}`, due)) planned++;
    }
  }
  return planned;
}

type Ctx = { vars: Record<string, string>; customerId: string | null; phone: string | null; email: string | null; smsOk: boolean; emailOk: boolean; skip?: string };

/** Ask for stars on our own page first, unless the business chose to send people straight to Google. */
const starsFirst = (org: Org) => org.settings.reviews?.starsFirst ?? true;

const firstName = (n: string | null | undefined) => (n ?? "").split(" ")[0] || "there";

async function buildContext(recipe: RecipeKey, entityId: string, org: Org, dedupeKey: string): Promise<Ctx> {
  const db = systemDb();
  const base = { company: org.name, review_link: org.settings.googleReviewUrl ?? "" };
  const cust = async (id: string | null) => (id ? (await db.select().from(customers).where(eq(customers.id, id)))[0] : undefined);
  const fromCustomer = (c: typeof customers.$inferSelect | undefined, extra: Record<string, string>, promotional: boolean): Ctx => ({
    vars: { ...base, first_name: firstName(c?.firstName ?? c?.displayName), ...extra },
    customerId: c?.id ?? null,
    phone: c?.phone ?? null,
    email: c?.email ?? null,
    smsOk: !!c && c.smsOptIn && !c.deletedAt,
    emailOk: !!c && !c.deletedAt && (!promotional || c.emailOptIn),
  });
  if (recipe === "appointment_reminder" || recipe === "review_request") {
    const [j] = await db.select({ j: jobs, a: addresses }).from(jobs).leftJoin(addresses, eq(addresses.id, jobs.addressId)).where(eq(jobs.id, entityId));
    if (!j) return { vars: {}, customerId: null, phone: null, email: null, smsOk: false, emailOk: false, skip: "Job no longer exists" };
    const c = await cust(j.j.customerId);
    const addr = j.a ?? (c ? (await db.select().from(addresses).where(eq(addresses.customerId, c.id)).orderBy(desc(addresses.isPrimary), asc(addresses.createdAt)).limit(1))[0] : undefined);
    const ctx = fromCustomer(c, { job_number: String(j.j.number), job_date: j.j.startsAt ? fmtTz(j.j.startsAt, org.timezone, "EEEE, MMMM d") : "", job_time: j.j.startsAt ? fmtTz(j.j.startsAt, org.timezone, "h:mm a") : "", address: addr ? [addr.line1, addr.city].filter(Boolean).join(", ") : "your property" }, RECIPE[recipe].promotional);
    if (recipe === "appointment_reminder") {
      if (!["scheduled", "rescheduled"].includes(j.j.status) || j.j.deletedAt) ctx.skip = "Job is no longer scheduled";
      else if (!j.j.startsAt || !dedupeKey.endsWith(j.j.startsAt.toISOString())) ctx.skip = "Job was moved (a new reminder is planned for the new time)";
    } else {
      if (j.j.status !== "completed") ctx.skip = "Job is no longer completed";
      else if (!org.settings.googleReviewUrl) ctx.skip = "No review link set (Growth → Reviews)";
      else if (c) {
        const [recent] = await db.execute<{ n: number }>(sql`
          select count(*)::int as n from automation_runs r join jobs j on j.id = r.entity_id
          where r.organization_id = ${org.id} and r.automation_id in (select id from automations where organization_id = ${org.id} and recipe = 'review_request')
            and r.status = 'sent' and j.customer_id = ${c.id} and r.executed_at > now() - interval '180 days'`);
        if (recent.n > 0) ctx.skip = "Customer was asked for a review in the last 6 months";
      }
      if (!ctx.skip && starsFirst(org)) {
        const link = await reviewLinkForJob(org.id, j.j.id, c?.id ?? null);
        ctx.vars.review_link = link.url;
        if (link.answered) ctx.skip = "They already rated you";
      }
    }
    return ctx;
  }
  if (recipe === "invoice_overdue") {
    const [i] = await db.select().from(invoices).where(eq(invoices.id, entityId));
    if (!i) return { vars: {}, customerId: null, phone: null, email: null, smsOk: false, emailOk: false, skip: "Invoice no longer exists" };
    const c = await cust(i.customerId);
    const balance = i.totalCents - i.amountPaidCents;
    const ctx = fromCustomer(c, { invoice_number: String(i.number), balance: formatMoney(balance), due_date: i.dueDate ?? "", invoice_link: invoicePublicUrl(i.publicToken) }, false);
    if (!["open", "partially_paid"].includes(i.status) || balance <= 0) ctx.skip = "Invoice is paid or void";
    return ctx;
  }
  if (recipe === "estimate_follow_up") {
    const [e] = await db.select().from(estimates).where(eq(estimates.id, entityId));
    if (!e) return { vars: {}, customerId: null, phone: null, email: null, smsOk: false, emailOk: false, skip: "Estimate no longer exists" };
    const extra = { estimate_number: String(e.number), total: formatMoney(e.totalCents), estimate_link: estimatePublicUrl(e.publicToken) };
    let ctx: Ctx;
    if (e.customerId) ctx = fromCustomer(await cust(e.customerId), extra, false);
    else {
      const [l] = e.leadId ? await db.select().from(leads).where(eq(leads.id, e.leadId)) : [];
      ctx = { vars: { ...base, first_name: firstName(l?.firstName ?? l?.displayName), ...extra }, customerId: null, phone: l?.phone ?? null, email: l?.email ?? null, smsOk: !!l, emailOk: !!l };
    }
    if (!["sent", "viewed"].includes(e.status) || e.deletedAt) ctx.skip = "Estimate was already answered";
    return ctx;
  }
  // new_lead_reply
  const [l] = await db.select().from(leads).where(eq(leads.id, entityId));
  if (!l) return { vars: {}, customerId: null, phone: null, email: null, smsOk: false, emailOk: false, skip: "Lead no longer exists" };
  return { vars: { ...base, first_name: firstName(l.firstName ?? l.displayName) }, customerId: null, phone: l.phone, email: l.email, smsOk: true, emailOk: true };
}

const LINK: Record<string, string> = { job: "/jobs/", invoice: "/invoices/", estimate: "/estimates/", lead: "/leads/" };
type Outcome = { status: "sent" | "skipped" | "failed"; detail: string; channel?: string; stop?: boolean };
type Row = { run: typeof automationRuns.$inferSelect; a: Automation; org: Org };

async function loadFlow(a: Automation, versionId: string | null): Promise<Flow> {
  const id = versionId ?? a.activeVersionId;
  if (id) {
    const [v] = await systemDb().select({ flow: automationVersions.flow }).from(automationVersions).where(eq(automationVersions.id, id));
    if (v) return v.flow;
  }
  return legacyFlow(a);
}

/** Text and/or email, as the step says. */
async function sendMessage(row: Row, c: SendMessage, ctx: Ctx): Promise<Outcome> {
  const recipe = row.a.recipe as RecipeKey;
  const promo = RECIPE[recipe]?.promotional ?? false;
  const tried: string[] = [];
  let sent: string[] = [];
  const text = async () => {
    if (!(ctx.phone && ctx.smsOk && c.sms.body.trim())) {
      tried.push(!ctx.phone ? "Text: no mobile number" : !ctx.smsOk ? "Text: customer opted out" : "Text: no message");
      return false;
    }
    const body = renderTemplate(c.sms.body, ctx.vars) + (promo ? " Reply STOP to opt out." : "");
    const r = await sendSms(systemActor(row.org), { customerId: ctx.customerId ?? undefined, phone: ctx.customerId ? undefined : ctx.phone, body, category: `automation.${recipe}` });
    if (r.ok && (r.data.status === "sent" || r.data.status === "queued")) return true;
    tried.push(`Text: ${r.ok ? (r.data.error ?? r.data.status) : r.error.message}`);
    return false;
  };
  const email = async () => {
    if (!(ctx.email && ctx.emailOk && c.email.body.trim())) {
      tried.push(!ctx.email ? "Email: no address" : !ctx.emailOk ? "Email: customer opted out" : "Email: no message");
      return false;
    }
    const body = renderTemplate(c.email.body, ctx.vars);
    const subject = renderTemplate(c.email.subject || row.a.name, ctx.vars);
    const footer = promo && ctx.customerId ? `<p style="color:#888;font-size:12px">You're receiving this because you're a customer of ${escapeHtml(row.org.name)}. <a href="${unsubscribeUrl(ctx.customerId, "email")}">Unsubscribe</a></p>` : "";
    const m = await sendEmail({
      organizationId: row.org.id,
      to: ctx.email,
      subject,
      category: `automation.${recipe}`,
      entityType: row.run.entityType,
      entityId: row.run.entityId,
      html: emailLayout({ businessName: row.org.name, heading: subject, bodyHtml: body.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("") + footer }),
      text: body,
    });
    if (m.status === "sent") return true;
    tried.push(`Email: ${m.error ?? m.status}`);
    return false;
  };
  if (c.sms.on && (await text())) sent.push("sms");
  // "Only email when the text can't go out": skip the email once the text went.
  if (c.email.on && !(c.emailIfNoText && c.sms.on && sent.length) && (await email())) sent.push("email");
  sent = [...new Set(sent)];
  if (sent.length) return { status: "sent", detail: sent.length === 2 ? "Text and email sent" : sent[0] === "sms" ? "Text sent" : "Email sent", channel: sent.length === 2 ? "sms+email" : sent[0] };
  return { status: "failed", detail: tried.join(" · ") || "Nothing to send" };
}

async function membersIn(organizationId: string, roleKeys: string[] | null) {
  const rows = await systemDb()
    .select({ userId: memberships.userId })
    .from(memberships)
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.organizationId, organizationId), eq(memberships.status, "active"), roleKeys ? inArray(roles.key, roleKeys) : undefined));
  return rows.map((r) => r.userId);
}

/** Has this person texted in since `since`? Matched on the customer, or on the last 10 digits of the phone. */
async function repliedSince(organizationId: string, ctx: Ctx, since: Date) {
  const digits = (ctx.phone ?? "").replace(/\D/g, "").slice(-10);
  if (!ctx.customerId && digits.length < 10) return false;
  const rows = await systemDb().execute<{ n: number }>(sql`
    select count(*)::int as n from messages m join conversations c on c.id = m.conversation_id
    where c.organization_id = ${organizationId} and m.direction = 'inbound' and m.created_at >= ${since.toISOString()}
      and (${ctx.customerId ? sql`c.customer_id = ${ctx.customerId}` : sql`false`} or ${digits.length === 10 ? sql`right(regexp_replace(c.contact_phone, '\D', '', 'g'), 10) = ${digits}` : sql`false`})`);
  return (rows[0]?.n ?? 0) > 0;
}

async function runStep(row: Row, step: Step, ctx: Ctx): Promise<Outcome> {
  const link = LINK[row.run.entityType] ? `${LINK[row.run.entityType]}${row.run.entityId}` : undefined;
  const fill = (t: string) => renderTemplate(t, ctx.vars);
  switch (step.type) {
    case "send_message":
      return sendMessage(row, step.config as SendMessage, ctx);
    case "notify_admin": {
      const c = step.config as StepConfig["notify_admin"];
      const n = await notifyUsers(row.org.id, await membersIn(row.org.id, ["owner", "admin"]), { type: "automation.alert", title: fill(c.title), body: fill(c.body) || undefined, link });
      return { status: "sent", detail: `Told ${n} admin${n === 1 ? "" : "s"}`, channel: "notify" };
    }
    case "notify_team": {
      const c = step.config as StepConfig["notify_team"];
      const ids = await membersIn(row.org.id, c.group === "everyone" ? null : [c.group]);
      const n = await notifyUsers(row.org.id, ids, { type: "automation.alert", title: fill(c.title), body: fill(c.body) || undefined, link });
      return { status: "sent", detail: `Told ${n} ${n === 1 ? "person" : "people"}`, channel: "notify" };
    }
    case "create_task": {
      const c = step.config as StepConfig["create_task"];
      const assignee = c.assigneeId && (await membersIn(row.org.id, null)).includes(c.assigneeId) ? c.assigneeId : null;
      await systemDb()
        .insert(tasks)
        .values({ organizationId: row.org.id, title: fill(c.title), description: `From the ${row.a.name} automation`, dueAt: addMinutes(new Date(), c.dueInHours * 60), assigneeId: assignee, entityType: row.run.entityType, entityId: row.run.entityId, sourceKey: `automation:${row.run.id}` })
        .onConflictDoNothing();
      return { status: "sent", detail: `Task created: ${fill(c.title)}`, channel: "task" };
    }
    case "wait_reply": {
      const replied = await repliedSince(row.org.id, ctx, row.run.createdAt);
      return replied ? { status: "skipped", detail: "They replied, so the rest stopped", stop: true } : { status: "sent", detail: "No reply, carried on", channel: "wait" };
    }
    case "delay":
      return { status: "sent", detail: "Waited", channel: "wait" };
  }
}

/** Sends every run that is due, one step each, and plans the next step. Each run is claimed first so two workers never send the same message. */
export async function runDueAutomations(now = new Date(), limit = 50) {
  const db = systemDb();
  const claimed = await db.execute<{ id: string }>(sql`
    update automation_runs set attempts = attempts + 1
    where id in (select id from automation_runs where status = 'scheduled' and due_at <= ${now.toISOString()} and attempts < 3 order by due_at limit ${limit} for update skip locked)
    returning id`);
  const summary = { sent: 0, skipped: 0, failed: 0 };
  for (const { id } of claimed) {
    const [row] = await db.select({ run: automationRuns, a: automations, org: organizations }).from(automationRuns).innerJoin(automations, eq(automations.id, automationRuns.automationId)).innerJoin(organizations, eq(organizations.id, automationRuns.organizationId)).where(eq(automationRuns.id, id));
    const finish = async (status: "sent" | "skipped" | "failed" | "cancelled", detail: string, channel?: string) => {
      await db.update(automationRuns).set({ status, detail, channel: channel ?? null, executedAt: new Date() }).where(eq(automationRuns.id, id));
      if (status === "sent") summary.sent++;
      else if (status === "failed") summary.failed++;
      else summary.skipped++;
    };
    try {
      if (!row.a.enabled) {
        await finish("cancelled", "Automation was turned off");
        continue;
      }
      const flow = await loadFlow(row.a, row.run.versionId);
      let step = row.run.stepId ? flow.steps.find((s) => s.id === row.run.stepId) : undefined;
      if (!row.run.stepId) {
        // First run of a sequence: Wait steps at the top push it back before anything happens.
        const first = advance(flow, flow.start);
        if (!first) {
          await finish("skipped", "This version has no steps");
          continue;
        }
        if (first.minutes > 0) {
          await db.update(automationRuns).set({ stepId: first.step.id, dueAt: addMinutes(now, first.minutes), attempts: 0, versionId: row.run.versionId ?? row.a.activeVersionId }).where(eq(automationRuns.id, id));
          continue;
        }
        step = first.step;
        await db.update(automationRuns).set({ stepId: step.id, versionId: row.run.versionId ?? row.a.activeVersionId }).where(eq(automationRuns.id, id));
      }
      if (!step) {
        await finish("skipped", "That step was removed from the automation");
        continue;
      }
      const recipe = row.a.recipe as RecipeKey;
      const aud = await audienceOk(row.a, row.run.entityType, row.run.entityId);
      if (!aud.ok) {
        await finish("skipped", aud.why ?? "Not in this automation's audience");
        continue;
      }
      const ctx = await buildContext(recipe, row.run.entityId, row.org, row.run.dedupeKey.split(">")[0]);
      if (ctx.skip) {
        await finish("skipped", ctx.skip);
        continue;
      }
      const out = await runStep(row, step, ctx);
      await finish(out.status, `${STEP_INFO[step.type].label}: ${out.detail}`, out.channel);
      if (out.stop) continue;
      const next = advance(flow, step.next);
      if (next)
        await db
          .insert(automationRuns)
          .values({
            organizationId: row.run.organizationId,
            automationId: row.a.id,
            entityType: row.run.entityType,
            entityId: row.run.entityId,
            dedupeKey: `${row.run.dedupeKey.split(">")[0]}>${next.step.id}`,
            dueAt: addMinutes(now, next.minutes),
            versionId: row.run.versionId ?? row.a.activeVersionId,
            stepId: next.step.id,
          })
          .onConflictDoNothing();
    } catch (e) {
      await db.update(automationRuns).set({ detail: e instanceof Error ? e.message : String(e) }).where(eq(automationRuns.id, id));
      summary.failed++;
    }
  }
  return summary;
}

/** Everything the every-minute cron does for automations. */
export async function automationTick(now = new Date()) {
  const orgs = await systemDb().select({ id: organizations.id }).from(organizations).where(isNull(organizations.deletedAt));
  let planned = 0;
  for (const o of orgs) planned += await scheduleTimeBased(o.id, now);
  return { planned, ...(await runDueAutomations(now)) };
}
