import "server-only";
import { and, asc, desc, eq, gte, inArray, isNull, lte, sql } from "drizzle-orm";
import { addDays, addMinutes } from "date-fns";
import { TZDate } from "@date-fns/tz";
import { systemDb } from "@/server/db/client";
import { addresses, automationRuns, automations, customers, estimates, invoices, jobs, leads, organizations } from "@/server/db/schema";
import { systemActor } from "@/server/domain/_core/actor";
import { sendSms } from "@/server/domain/inbox";
import { estimatePublicUrl } from "@/server/domain/estimates";
import { invoicePublicUrl } from "@/server/domain/invoices";
import { sendEmail } from "@/server/integrations/email";
import { unsubscribeUrl } from "@/server/domain/marketing";
import { emailLayout } from "@/server/integrations/email/templates";
import { escapeHtml } from "@/lib/html";
import { formatMoney } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";
import { RECIPE, RECIPES, renderTemplate, type RecipeKey } from "@/lib/automation-recipes";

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
}

async function enabled(organizationId: string, recipe: RecipeKey) {
  const [a] = await systemDb().select().from(automations).where(and(eq(automations.organizationId, organizationId), eq(automations.recipe, recipe), eq(automations.enabled, true)));
  return a ?? null;
}

async function schedule(a: Automation, entityType: string, entityId: string, dedupeKey: string, dueAt: Date) {
  const [r] = await systemDb().insert(automationRuns).values({ organizationId: a.organizationId, automationId: a.id, entityType, entityId, dedupeKey, dueAt }).onConflictDoNothing().returning({ id: automationRuns.id });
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
  const a = await enabled(e.organizationId, map.recipe);
  if (!a) return "skipped" as const;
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
      .where(and(eq(jobs.organizationId, organizationId), inArray(jobs.status, ["scheduled", "rescheduled"]), isNull(jobs.deletedAt), gte(jobs.startsAt, addMinutes(now, 60)), lte(jobs.startsAt, addMinutes(now, lead + 24 * 60))));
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
      else if (!org.settings.googleReviewUrl) ctx.skip = "No review link set (Settings → Operations)";
      else if (c) {
        const [recent] = await db.execute<{ n: number }>(sql`
          select count(*)::int as n from automation_runs r join jobs j on j.id = r.entity_id
          where r.organization_id = ${org.id} and r.automation_id in (select id from automations where organization_id = ${org.id} and recipe = 'review_request')
            and r.status = 'sent' and j.customer_id = ${c.id} and r.executed_at > now() - interval '180 days'`);
        if (recent.n > 0) ctx.skip = "Customer was asked for a review in the last 6 months";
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

/** Sends every run that is due. Each run is claimed first so two workers never send the same message. */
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
      const recipe = row.a.recipe as RecipeKey;
      const ctx = await buildContext(recipe, row.run.entityId, row.org, row.run.dedupeKey);
      if (ctx.skip) {
        await finish("skipped", ctx.skip);
        continue;
      }
      const promo = RECIPE[recipe].promotional;
      const tried: string[] = [];
      const wantSms = row.a.channel === "sms" || row.a.channel === "sms_then_email";
      const wantEmail = row.a.channel === "email" || row.a.channel === "sms_then_email";
      if (wantSms && ctx.phone && ctx.smsOk && row.a.smsTemplate) {
        const body = renderTemplate(row.a.smsTemplate, ctx.vars) + (promo ? " Reply STOP to opt out." : "");
        const r = await sendSms(systemActor(row.org), { customerId: ctx.customerId ?? undefined, phone: ctx.customerId ? undefined : ctx.phone, body, category: `automation.${recipe}` });
        if (r.ok && (r.data.status === "sent" || r.data.status === "queued")) {
          await finish("sent", "Text sent", "sms");
          continue;
        }
        tried.push(`Text: ${r.ok ? (r.data.error ?? r.data.status) : r.error.message}`);
      } else if (wantSms) tried.push(!ctx.phone ? "Text: no mobile number" : !ctx.smsOk ? "Text: customer opted out" : "Text: no message");
      if (wantEmail && ctx.email && ctx.emailOk && row.a.emailTemplate) {
        const text = renderTemplate(row.a.emailTemplate, ctx.vars);
        const subject = renderTemplate(row.a.emailSubject ?? row.a.name, ctx.vars);
        const footer = promo && ctx.customerId ? `<p style="color:#888;font-size:12px">You're receiving this because you're a customer of ${escapeHtml(row.org.name)}. <a href="${unsubscribeUrl(ctx.customerId, "email")}">Unsubscribe</a></p>` : "";
        const m = await sendEmail({
          organizationId: row.org.id,
          to: ctx.email,
          subject,
          category: `automation.${recipe}`,
          entityType: row.run.entityType,
          entityId: row.run.entityId,
          html: emailLayout({ businessName: row.org.name, heading: subject, bodyHtml: text.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("") + footer }),
          text,
        });
        if (m.status === "sent") {
          await finish("sent", "Email sent", "email");
          continue;
        }
        tried.push(`Email: ${m.error ?? m.status}`);
      } else if (wantEmail) tried.push(!ctx.email ? "Email: no address" : !ctx.emailOk ? "Email: customer opted out" : "Email: no message");
      await finish("failed", tried.join(" · ") || "Nothing to send");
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
