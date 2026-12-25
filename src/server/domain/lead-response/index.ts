import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, gt, lt, lte, ne, or, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { automations, conversations, leadResponseJobs, leads, messages, messagingNumbers, organizations } from "@/server/db/schema";
import { sendSms } from "../inbox";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { escapeHtml } from "@/lib/html";
import { appUrl } from "@/lib/app-url";
import { toE164 } from "@/lib/phone";
import { renderTemplate } from "@/lib/automation-recipes";
import { composeMissedText, DEFAULT_LEAD_RESPONSE, MISSED_DELAYS, MISSED_TEMPLATE_KEYS, SPEED_DELAYS, type LeadResponseSettings } from "@/lib/lead-response";
import { defineCommand, query } from "../_core/command";
import { systemActor, type Actor } from "../_core/actor";
import { invalid } from "../_core/errors";

type Org = typeof organizations.$inferSelect;

// ---------- Settings ----------

export type ResolvedLeadResponse = {
  alert: { sms: boolean; email: boolean; phone: string; emailTo: string };
  speed: { enabled: boolean; delayMinutes: number; message: string };
  missed: { enabled: boolean; delayMinutes: number; template: string; custom: string; useVoicemail: boolean; alsoAi: boolean };
};

const nearest = (n: number, options: readonly number[]) => options.reduce((a, b) => (Math.abs(b - n) < Math.abs(a - n) ? b : a));

/** Settings with every blank filled in, so callers never deal with "undefined". */
export function resolveLeadResponse(s: LeadResponseSettings | undefined): ResolvedLeadResponse {
  return {
    alert: { sms: !!s?.alert?.sms, email: !!s?.alert?.email, phone: s?.alert?.phone ?? "", emailTo: s?.alert?.emailTo ?? "" },
    speed: { ...DEFAULT_LEAD_RESPONSE.speed, ...(s?.speed ?? {}) },
    missed: { ...DEFAULT_LEAD_RESPONSE.missed, ...(s?.missed ?? {}) },
  };
}

export async function getLeadResponse(actor: Actor) {
  return query(actor, "settings.manage", async (tx) => {
    const [o] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    return resolveLeadResponse(o?.settings.leadResponse);
  });
}

const saveInput = z.object({
  alert: z.object({ sms: z.boolean(), email: z.boolean(), phone: z.string().trim().max(30), emailTo: z.string().trim().max(200) }),
  speed: z.object({ enabled: z.boolean(), delayMinutes: z.number().int().min(0).max(3), message: z.string().trim().max(600) }),
  missed: z.object({ enabled: z.boolean(), delayMinutes: z.number().int().min(1).max(3), template: z.string().refine((t) => (MISSED_TEMPLATE_KEYS as readonly string[]).includes(t), "Unknown template"), custom: z.string().trim().max(600), useVoicemail: z.boolean(), alsoAi: z.boolean() }),
});

export const saveLeadResponse = defineCommand({
  name: "leadResponse.save",
  permission: "settings.manage",
  input: saveInput,
  run: async ({ tx, actor }, input) => {
    const errors: Record<string, string[]> = {};
    if (input.alert.sms && !toE164(input.alert.phone)) errors["alert.phone"] = ["Enter the mobile number to text"];
    if (input.alert.email && !/^\S+@\S+\.\S+$/.test(input.alert.emailTo)) errors["alert.emailTo"] = ["Enter the email to send to"];
    if (input.speed.enabled && !input.speed.message) errors["speed.message"] = ["Write the text a new lead gets"];
    if (input.missed.enabled && input.missed.template === "custom" && !input.missed.custom) errors["missed.custom"] = ["Write your own message, or pick a ready-made one"];
    if (Object.keys(errors).length) throw invalid("Check the highlighted fields", errors);
    const value: LeadResponseSettings = {
      alert: { sms: input.alert.sms, email: input.alert.email, phone: input.alert.phone, emailTo: input.alert.emailTo },
      speed: { enabled: input.speed.enabled, delayMinutes: nearest(input.speed.delayMinutes, SPEED_DELAYS), message: input.speed.message },
      missed: { ...input.missed, delayMinutes: nearest(input.missed.delayMinutes, MISSED_DELAYS) },
    };
    const [cur] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    await tx.update(organizations).set({ settings: { ...(cur?.settings ?? {}), leadResponse: value } }).where(eq(organizations.id, actor.organizationId));
    // The older "instant reply" automation answers the same leads but only runs on the daily sweep: switch it off so one fast text goes out.
    if (value.speed?.enabled) await tx.update(automations).set({ enabled: false }).where(and(eq(automations.organizationId, actor.organizationId), eq(automations.recipe, "new_lead_reply")));
    return { saved: true };
  },
});

/** Recent activity for the settings card: what was sent, skipped and why. */
export async function recentLeadResponses(actor: Actor, limit = 8) {
  return query(actor, "settings.manage", (tx) =>
    tx
      .select({ id: leadResponseJobs.id, kind: leadResponseJobs.kind, status: leadResponseJobs.status, detail: leadResponseJobs.detail, dueAt: leadResponseJobs.dueAt, executedAt: leadResponseJobs.executedAt, who: leads.displayName, caller: sql<string | null>`${leadResponseJobs.payload}->>'from'` })
      .from(leadResponseJobs)
      .leftJoin(leads, sql`${leads.id}::text = ${leadResponseJobs.payload}->>'leadId'`)
      .where(eq(leadResponseJobs.organizationId, actor.organizationId))
      .orderBy(desc(leadResponseJobs.createdAt))
      .limit(limit),
  );
}

// ---------- Owner alert + speed to lead (a new lead came in) ----------

const loadOrg = async (id: string) => (await systemDb().select().from(organizations).where(eq(organizations.id, id)))[0] as Org | undefined;

/** Claims a one-time slot so a retried event never alerts or texts twice. */
async function claim(orgId: string, kind: string, key: string, dueAt: Date, payload: Record<string, unknown>) {
  const [r] = await systemDb().insert(leadResponseJobs).values({ organizationId: orgId, kind, dedupeKey: key, dueAt, payload, status: kind === "lead_alert" ? "sent" : "pending", executedAt: kind === "lead_alert" ? new Date() : null }).onConflictDoNothing().returning({ id: leadResponseJobs.id });
  return r?.id ?? null;
}

/** A lead that won't be texted still gets a line on the activity list saying why. */
const note = (orgId: string, leadId: string, why: string) =>
  systemDb().insert(leadResponseJobs).values({ organizationId: orgId, kind: "speed_to_lead", dedupeKey: leadId, dueAt: new Date(), status: "skipped", detail: why, executedAt: new Date(), payload: { leadId } }).onConflictDoNothing();

const setJob = (id: string, status: "sent" | "skipped" | "failed", detail: string) => systemDb().update(leadResponseJobs).set({ status, detail: detail.slice(0, 300), executedAt: new Date() }).where(eq(leadResponseJobs.id, id));

/** A website lead arrived: tell the owner right away and queue the "we got your form" text. */
export async function onNewLead(e: { organizationId: string; entityId: string | null; occurredAt: Date | string; actorUserId: string | null }) {
  if (!e.entityId) return "skipped";
  const at = new Date(e.occurredAt);
  if (Date.now() - at.getTime() > 86400_000) return "skipped";
  const org = await loadOrg(e.organizationId);
  if (!org || org.deletedAt) return "skipped";
  const cfg = resolveLeadResponse(org.settings.leadResponse);
  // Leads staff typed in themselves, and imports, are not new inquiries. Say so on the activity list instead of staying silent.
  if (e.actorUserId) {
    if (cfg.speed.enabled) await note(org.id, e.entityId, "Someone on your team added this lead, so it wasn't texted");
    return "skipped";
  }
  const db = systemDb();
  const [lead] = await db.select().from(leads).where(eq(leads.id, e.entityId));
  if (!lead) return "skipped";
  const who = lead.displayName;

  if ((cfg.alert.sms || cfg.alert.email) && (await claim(org.id, "lead_alert", lead.id, at, { leadId: lead.id }))) {
    const link = `${appUrl()}/leads/${lead.id}`;
    const bits = [lead.phone, lead.email].filter(Boolean).join(" · ");
    if (cfg.alert.sms && toE164(cfg.alert.phone)) {
      const body = `New lead for ${org.name}: ${who}${bits ? ` (${bits})` : ""}${lead.message ? ` - "${lead.message.slice(0, 80)}"` : ""} ${link}`;
      await sendSms(systemActor(org), { phone: cfg.alert.phone, body: body.slice(0, 600), category: "lead_alert" }).catch((err) => console.error("lead alert text failed", err));
    }
    if (cfg.alert.email && cfg.alert.emailTo) {
      await sendEmail({
        organizationId: org.id,
        to: cfg.alert.emailTo,
        subject: `New lead: ${who}`,
        category: "lead_alert",
        entityType: "lead",
        entityId: lead.id,
        html: emailLayout({
          businessName: org.name,
          heading: `New lead: ${who}`,
          bodyHtml: `<p>${escapeHtml([lead.phone, lead.email].filter(Boolean).join(" · ") || "No contact details given")}</p>${lead.message ? `<p>${escapeHtml(lead.message)}</p>` : ""}`,
          action: { label: "Open lead", url: link },
        }),
        text: [`New lead: ${who}`, bits, lead.message, link].filter(Boolean).join("\n"),
      }).catch((err) => console.error("lead alert email failed", err));
    }
  }

  // Somebody writing in the website chat is already talking to the business, and may not have agreed to texts.
  if (lead.utmSource === "website-chat") return;
  if (cfg.speed.enabled && !toE164(lead.phone)) await note(org.id, lead.id, "The lead gave no mobile number");
  else if (cfg.speed.enabled && cfg.speed.message.trim()) {
    await claim(org.id, "speed_to_lead", lead.id, new Date(at.getTime() + cfg.speed.delayMinutes * 60_000), { leadId: lead.id });
  }
  return undefined;
}

// ---------- Missed calls ----------

/** A call nobody picked up. One job per call; a later transcript is attached before it is sent. */
export async function recordMissedCall(orgId: string, c: { callId: string; from: string; to: string; at: Date; voicemail: string | null; ai?: boolean }) {
  const org = await loadOrg(orgId);
  if (!org || org.deletedAt) return "skipped";
  const cfg = resolveLeadResponse(org.settings.leadResponse);
  if (!cfg.missed.enabled) return "off";
  if (c.ai && !cfg.missed.alsoAi) return "ai_answered";
  if (Date.now() - c.at.getTime() > 3600_000) return "stale";
  const from = toE164(c.from);
  if (!from) return "bad_number";
  const id = await claim(orgId, "missed_call", c.callId, new Date(Math.max(c.at.getTime(), Date.now() - 60_000) + cfg.missed.delayMinutes * 60_000), { from, to: toE164(c.to) ?? c.to, callId: c.callId, transcript: c.voicemail });
  if (!id) return "duplicate";
  // Someone who rings again and again gets one text, not one per call: only the earliest call's job stays live.
  if (await earlierCallerJob(orgId, from, id)) {
    await setJob(id, "skipped", "They already have a missed-call text for an earlier call");
    return "repeat_caller";
  }
  return "queued";
}

/** An earlier missed-call job for the same caller in the last day that is waiting, being sent, or already sent. */
async function earlierCallerJob(orgId: string, from: string, thisId: string) {
  const db = systemDb();
  const [me] = await db.select({ createdAt: leadResponseJobs.createdAt }).from(leadResponseJobs).where(eq(leadResponseJobs.id, thisId));
  if (!me) return false;
  const rows = await db
    .select({ id: leadResponseJobs.id, createdAt: leadResponseJobs.createdAt })
    .from(leadResponseJobs)
    .where(
      and(
        eq(leadResponseJobs.organizationId, orgId),
        eq(leadResponseJobs.kind, "missed_call"),
        sql`${leadResponseJobs.payload}->>'from' = ${from}`,
        gt(leadResponseJobs.createdAt, new Date(Date.now() - 86400_000)),
        or(eq(leadResponseJobs.status, "pending"), eq(leadResponseJobs.status, "sent"), and(eq(leadResponseJobs.status, "skipped"), eq(leadResponseJobs.detail, "Working on it"))),
      ),
    );
  return rows.some((r) => r.id !== thisId && (r.createdAt < me.createdAt || (r.createdAt.getTime() === me.createdAt.getTime() && r.id < thisId)));
}

/** The business called this number: a pending missed-call text is no longer needed. */
export async function cancelMissedCallFor(orgId: string, phone: string) {
  const p = toE164(phone);
  if (!p) return 0;
  const r = await systemDb()
    .update(leadResponseJobs)
    .set({ status: "skipped", detail: "You already called them back", executedAt: new Date() })
    .where(and(eq(leadResponseJobs.organizationId, orgId), eq(leadResponseJobs.kind, "missed_call"), eq(leadResponseJobs.status, "pending"), sql`${leadResponseJobs.payload}->>'from' = ${p}`))
    .returning({ id: leadResponseJobs.id });
  return r.length;
}

/** The call's transcript or summary arrived. Kept on the pending job so the text can use it. */
export async function attachCallText(callId: string, t: { transcript: string | null; summary: string | null }, onlyOrg?: string) {
  const [job] = await systemDb()
    .select()
    .from(leadResponseJobs)
    .where(and(eq(leadResponseJobs.kind, "missed_call"), eq(leadResponseJobs.dedupeKey, callId), onlyOrg ? eq(leadResponseJobs.organizationId, onlyOrg) : undefined));
  if (!job) return "no_call";
  const payload = { ...job.payload, ...(t.transcript ? { transcript: t.transcript } : {}), ...(t.summary ? { summary: t.summary } : {}) };
  await systemDb().update(leadResponseJobs).set({ payload }).where(eq(leadResponseJobs.id, job.id));
  return "attached";
}

// ---------- Sending ----------

/** A "we got your form" text is only useful soon after. The daily sweep must never send these in the middle of the night. */
const LATE_MS = 20 * 60_000;

type Job = typeof leadResponseJobs.$inferSelect;

async function runSpeed(job: Job, org: Org): Promise<[("sent" | "skipped" | "failed"), string]> {
  const cfg = resolveLeadResponse(org.settings.leadResponse);
  if (!cfg.speed.enabled) return ["skipped", "Speed to lead was switched off"];
  const db = systemDb();
  const [lead] = await db.select().from(leads).where(eq(leads.id, String(job.payload.leadId)));
  if (!lead || lead.deletedAt) return ["skipped", "Lead no longer exists"];
  if (!toE164(lead.phone)) return ["skipped", "The lead gave no mobile number"];
  // Somebody already texted or called them while the timer ran: don't talk over a person.
  // Anyone on the team (or another automation) who texted them from 10 minutes before they filled in the form until now.
  if (await hasHumanReply(org.id, lead.phone!, new Date(job.createdAt.getTime() - 10 * 60_000))) return ["skipped", "You already messaged them"];
  const body = renderTemplate(cfg.speed.message, { first_name: (lead.firstName ?? lead.displayName ?? "").split(" ")[0] || "there", company: org.name });
  const r = await sendSms(systemActor(org), { phone: lead.phone!, body, category: "speed_to_lead" });
  if (!r.ok) return ["skipped", r.error.message];
  return r.data.status === "not_sent" || r.data.status === "failed" ? ["failed", r.data.error ?? "Not sent"] : ["sent", "Texted"];
}

async function hasHumanReply(orgId: string, phone: string, since: Date) {
  const p = toE164(phone);
  if (!p) return false;
  const [row] = await systemDb()
    .select({ id: messages.id })
    .from(messages)
    .innerJoin(conversations, eq(conversations.id, messages.conversationId))
    .where(and(eq(messages.organizationId, orgId), eq(conversations.contactPhone, p), eq(messages.direction, "outbound"), gt(messages.createdAt, since), sql`${messages.category} not like 'speed_to_lead%' and ${messages.category} not like 'missed_call%' and ${messages.category} not like 'lead_alert%'`))
    .limit(1);
  return !!row;
}

async function runMissed(job: Job, org: Org): Promise<[("sent" | "skipped" | "failed"), string]> {
  const cfg = resolveLeadResponse(org.settings.leadResponse);
  if (!cfg.missed.enabled) return ["skipped", "Missed-call text was switched off"];
  const db = systemDb();
  const from = String(job.payload.from);
  // Never text the business's own lines or the owner's alert number.
  const own = await db.select({ e: messagingNumbers.e164 }).from(messagingNumbers).where(eq(messagingNumbers.organizationId, org.id));
  if (own.some((n) => n.e === from) || from === toE164(cfg.alert.phone)) return ["skipped", "That is one of your own numbers"];
  const [recent] = await db
    .select({ id: leadResponseJobs.id })
    .from(leadResponseJobs)
    .where(and(eq(leadResponseJobs.organizationId, org.id), eq(leadResponseJobs.kind, "missed_call"), ne(leadResponseJobs.id, job.id), sql`${leadResponseJobs.payload}->>'from' = ${from}`, or(and(eq(leadResponseJobs.status, "sent"), gt(leadResponseJobs.executedAt, new Date(Date.now() - 86400_000))), and(eq(leadResponseJobs.status, "skipped"), eq(leadResponseJobs.detail, "Working on it"), lt(leadResponseJobs.createdAt, job.createdAt)))))
    .limit(1);
  if (recent) return ["skipped", "They already got a missed-call text today"];
  if (await hasHumanReply(org.id, from, job.createdAt)) return ["skipped", "You already replied to them"];
  const { text, template } = composeMissedText(cfg.missed, { company: org.name, transcript: (job.payload.transcript as string) ?? null, summary: (job.payload.summary as string) ?? null });
  if (!text) return ["skipped", "Nothing to send"];
  const r = await sendSms(systemActor(org), { phone: from, body: text, category: `missed_call.${template}` });
  if (!r.ok) return ["skipped", r.error.message];
  return r.data.status === "not_sent" || r.data.status === "failed" ? ["failed", r.data.error ?? "Not sent"] : ["sent", `Texted (${template})`];
}

/** Sends everything that has come due. Jobs more than 20 minutes late are dropped: a "we got your form" text a day later is worse than none. */
export async function processDueLeadResponses(now = new Date(), limit = 50) {
  const db = systemDb();
  const due = await db.select().from(leadResponseJobs).where(and(eq(leadResponseJobs.status, "pending"), lte(leadResponseJobs.dueAt, now))).orderBy(asc(leadResponseJobs.dueAt)).limit(limit);
  const out = { sent: 0, skipped: 0, failed: 0 };
  for (const job of due) {
    // Claim the row so two workers (inline wait + cron) never send the same text.
    const [mine] = await db.update(leadResponseJobs).set({ status: "skipped", detail: "Working on it" }).where(and(eq(leadResponseJobs.id, job.id), eq(leadResponseJobs.status, "pending"))).returning({ id: leadResponseJobs.id });
    if (!mine) continue;
    try {
      const org = await loadOrg(job.organizationId);
      let res: ["sent" | "skipped" | "failed", string];
      if (!org || org.deletedAt) res = ["skipped", "Business no longer active"];
      else if (now.getTime() - job.dueAt.getTime() > LATE_MS) res = ["skipped", "Too late to be useful"];
      else if (job.kind === "speed_to_lead") res = await runSpeed(job, org);
      else if (job.kind === "missed_call") res = await runMissed(job, org);
      else res = ["skipped", "Unknown job"];
      await setJob(job.id, res[0], res[1]);
      out[res[0]]++;
    } catch (e) {
      await setJob(job.id, "failed", e instanceof Error ? e.message : String(e));
      out.failed++;
    }
  }
  return out;
}

/**
 * Runs due jobs, and when one is due within the next few minutes, waits for it and runs again. Meant for the tail of a
 * request (Next `after`), so "text within 3 minutes" works without a per-minute cron. The daily cron still sweeps anything missed.
 */
export async function settleLeadResponses(opts: { maxWaitMs?: number; sleep?: (ms: number) => Promise<void> } = {}) {
  const maxWait = opts.maxWaitMs ?? 200_000;
  const sleep = opts.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const start = Date.now();
  const totals = { sent: 0, skipped: 0, failed: 0 };
  for (let i = 0; i < 6; i++) {
    const r = await processDueLeadResponses();
    totals.sent += r.sent;
    totals.skipped += r.skipped;
    totals.failed += r.failed;
    const [next] = await systemDb()
      .select({ dueAt: leadResponseJobs.dueAt })
      .from(leadResponseJobs)
      .where(and(eq(leadResponseJobs.status, "pending"), gt(leadResponseJobs.dueAt, new Date()), gt(leadResponseJobs.createdAt, new Date(Date.now() - 20_000))))
      .orderBy(asc(leadResponseJobs.dueAt))
      .limit(1);
    if (!next) break;
    const wait = next.dueAt.getTime() - Date.now() + 500;
    if (Date.now() - start + wait > maxWait) break;
    await sleep(wait);
  }
  return totals;
}

export const LEAD_RESPONSE_JOB_KINDS = ["speed_to_lead", "missed_call", "lead_alert"] as const;

/** Leads from the last two days that never got a record, so the owner can see when Squall didn't process one at all. */
export async function leadsWithoutRecord(actor: Actor) {
  return query(actor, "settings.manage", async (tx) => {
    const rows = await tx.execute<{ id: string; name: string; created_at: Date }>(sql`
      select l.id, l.display_name as name, l.created_at from leads l
      where l.organization_id = ${actor.organizationId} and l.deleted_at is null and l.created_at > now() - interval '2 days'
        and not exists (select 1 from lead_response_jobs j where j.organization_id = l.organization_id and j.kind in ('speed_to_lead','lead_alert') and j.dedupe_key = l.id::text)
      order by l.created_at desc limit 5`);
    return [...rows];
  });
}
