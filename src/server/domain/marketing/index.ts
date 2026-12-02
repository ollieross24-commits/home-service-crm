import "server-only";
import { q } from "@/server/db/qualified";
import { createHmac, timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { and, asc, desc, eq, inArray, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { campaignRecipients, campaigns, customers, organizations, type Segment } from "@/server/db/schema";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { escapeHtml } from "@/lib/html";
import { toE164 } from "@/lib/phone";
import { renderTemplate } from "@/lib/automation-recipes";
import { defineCommand, query } from "../_core/command";
import { systemActor, type Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { sendSms } from "../inbox";
import { appUrl } from "@/lib/app-url";

/** CASL: implied consent lasts 2 years after the last purchase. */
const IMPLIED_DAYS = 730;
const DAY = 86400_000;

export type AudienceMember = { id: string; name: string; firstName: string; address: string; basis: "express" | "implied" };
export type Audience = { eligible: AudienceMember[]; excluded: { noAddress: number; optedOut: number; noConsent: number } };

const segmentSchema = z.object({
  tags: z.array(z.string().trim().min(1)).max(20).optional(),
  city: z.string().trim().max(80).optional().nullable().transform((v) => v || null),
  lastServiceOlderThanDays: z.coerce.number().int().min(1).max(3650).optional().nullable(),
  lastServiceWithinDays: z.coerce.number().int().min(1).max(3650).optional().nullable(),
  hasActivePlan: z.enum(["yes", "no"]).optional().nullable(),
  minLifetimeCents: z.coerce.number().int().min(0).optional().nullable(),
});

/** Who a campaign would reach right now, and why the others are left out. */
export async function computeAudience(organizationId: string, channel: "sms" | "email", seg: Segment, now = new Date()): Promise<Audience> {
  const rows = await systemDb().execute<{
    id: string; display_name: string; first_name: string | null; phone: string | null; email: string | null; sms_opt_in: boolean; email_opt_in: boolean;
    marketing_consent_at: Date | null; last_service: Date | null; lifetime: number; has_plan: boolean;
  }>(sql`
    select c.id, c.display_name, c.first_name, c.phone, c.email, c.sms_opt_in, c.email_opt_in, c.marketing_consent_at,
      (select max(j.completed_at) from jobs j where j.customer_id = c.id and j.status = 'completed' and j.deleted_at is null) as last_service,
      (select coalesce(sum(i.amount_paid_cents), 0)::bigint from invoices i where i.customer_id = c.id) as lifetime,
      exists(select 1 from service_plans p where p.customer_id = c.id and p.status = 'active') as has_plan
    from customers c
    where c.organization_id = ${organizationId} and c.deleted_at is null and c.merged_into_id is null and c.archived_at is null
      ${seg.tags?.length ? sql`and c.tags && ${sql`array[${sql.join(seg.tags.map((t) => sql`${t}`), sql`, `)}]::text[]`}` : sql``}
      ${seg.city ? sql`and exists(select 1 from addresses a where a.customer_id = c.id and a.city ilike ${seg.city})` : sql``}
    order by c.display_name`);
  const out: Audience = { eligible: [], excluded: { noAddress: 0, optedOut: 0, noConsent: 0 } };
  for (const r of rows) {
    const last = r.last_service ? new Date(r.last_service) : null;
    const ageDays = last ? (now.getTime() - last.getTime()) / DAY : Infinity;
    if (seg.lastServiceOlderThanDays && ageDays < seg.lastServiceOlderThanDays) continue;
    if (seg.lastServiceWithinDays && ageDays > seg.lastServiceWithinDays) continue;
    if (seg.hasActivePlan === "yes" && !r.has_plan) continue;
    if (seg.hasActivePlan === "no" && r.has_plan) continue;
    if (seg.minLifetimeCents && Number(r.lifetime) < seg.minLifetimeCents) continue;
    const address = channel === "sms" ? toE164(r.phone) : r.email;
    if (!address) {
      out.excluded.noAddress++;
      continue;
    }
    if (channel === "sms" ? !r.sms_opt_in : !r.email_opt_in) {
      out.excluded.optedOut++;
      continue;
    }
    const basis = r.marketing_consent_at ? "express" : ageDays <= IMPLIED_DAYS ? "implied" : null;
    if (!basis) {
      out.excluded.noConsent++;
      continue;
    }
    out.eligible.push({ id: r.id, name: r.display_name, firstName: r.first_name ?? r.display_name.split(" ")[0], address, basis });
  }
  return out;
}

export async function previewAudience(actor: Actor, channel: "sms" | "email", raw: unknown) {
  const seg = segmentSchema.parse(raw ?? {});
  return query(actor, "marketing.view", async () => computeAudience(actor.organizationId, channel, seg));
}

// ---------- Campaigns ----------

const campaignInput = z
  .object({
    id: z.uuid().optional(),
    name: z.string().trim().min(2, "Name the campaign").max(120),
    channel: z.enum(["sms", "email"]),
    segment: segmentSchema.default({ city: null }),
    smsBody: z.string().trim().max(480).optional().transform((v) => v || null),
    emailSubject: z.string().trim().max(200).optional().transform((v) => v || null),
    emailBody: z.string().trim().max(20000).optional().transform((v) => v || null),
  })
  .refine((v) => (v.channel === "sms" ? !!v.smsBody : !!v.emailSubject && !!v.emailBody), { message: "Write the message", path: ["smsBody"] });

export const saveCampaign = defineCommand({
  name: "marketing.saveCampaign",
  permission: "marketing.manage",
  input: campaignInput,
  run: async ({ tx, actor }, input) => {
    const values = { name: input.name, channel: input.channel, segment: input.segment, smsBody: input.smsBody, emailSubject: input.emailSubject, emailBody: input.emailBody };
    if (input.id) {
      const [c] = await tx.select().from(campaigns).where(and(eq(campaigns.id, input.id), eq(campaigns.organizationId, actor.organizationId)));
      if (!c) throw notFound("Campaign");
      if (c.status !== "draft") throw precondition("Only drafts can be edited.");
      await tx.update(campaigns).set(values).where(eq(campaigns.id, c.id));
      return { id: c.id };
    }
    const [c] = await tx.insert(campaigns).values({ organizationId: actor.organizationId, ...values, createdBy: actor.userId }).returning({ id: campaigns.id });
    return c;
  },
});

/** Freezes the audience into recipients and starts (or schedules) sending. */
export const launchCampaign = defineCommand({
  name: "marketing.launchCampaign",
  permission: "marketing.send",
  input: z.object({ id: z.uuid(), scheduledAt: z.iso.datetime({ offset: true }).optional().nullable(), confirm: z.literal(true, { error: "Confirm you want to send this campaign" }) }),
  run: async ({ tx, actor, emit }, input) => {
    const [c] = await tx.select().from(campaigns).where(and(eq(campaigns.id, input.id), eq(campaigns.organizationId, actor.organizationId)));
    if (!c) throw notFound("Campaign");
    if (c.status !== "draft") throw precondition("This campaign was already sent or scheduled.");
    const when = input.scheduledAt ? new Date(input.scheduledAt) : null;
    if (when && when.getTime() < Date.now() - 60_000) throw invalid("Pick a time in the future", { scheduledAt: ["Pick a time in the future"] });
    if (when) {
      await tx.update(campaigns).set({ status: "scheduled", scheduledAt: when }).where(eq(campaigns.id, c.id));
    } else {
      const n = await snapshot(c, tx);
      if (n === 0) throw precondition("Nobody in this audience can receive it. Widen the audience or check consent.");
    }
    await emit({ type: when ? "campaign.scheduled" : "campaign.started", entityType: "campaign", entityId: c.id, payload: { channel: c.channel } });
  },
});

async function snapshot(c: typeof campaigns.$inferSelect, db: Pick<ReturnType<typeof systemDb>, "insert" | "update">) {
  const aud = await computeAudience(c.organizationId, c.channel as "sms" | "email", c.segment);
  if (aud.eligible.length)
    await db
      .insert(campaignRecipients)
      .values(aud.eligible.map((m) => ({ organizationId: c.organizationId, campaignId: c.id, customerId: m.id, address: m.address, consentBasis: m.basis })))
      .onConflictDoNothing();
  await db.update(campaigns).set({ status: aud.eligible.length ? "sending" : "sent", startedAt: new Date(), finishedAt: aud.eligible.length ? null : new Date(), recipientCount: aud.eligible.length }).where(eq(campaigns.id, c.id));
  return aud.eligible.length;
}

export const cancelCampaign = defineCommand({
  name: "marketing.cancelCampaign",
  permission: "marketing.send",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [c] = await tx.select().from(campaigns).where(and(eq(campaigns.id, input.id), eq(campaigns.organizationId, actor.organizationId)));
    if (!c) throw notFound("Campaign");
    if (!["scheduled", "sending"].includes(c.status)) throw precondition("Only scheduled or sending campaigns can be stopped.");
    await tx.update(campaigns).set({ status: "cancelled", finishedAt: new Date() }).where(eq(campaigns.id, c.id));
    await tx.update(campaignRecipients).set({ status: "skipped", detail: "Campaign stopped" }).where(and(eq(campaignRecipients.campaignId, c.id), eq(campaignRecipients.status, "queued")));
  },
});

export const deleteCampaign = defineCommand({
  name: "marketing.deleteCampaign",
  permission: "marketing.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [c] = await tx.select().from(campaigns).where(and(eq(campaigns.id, input.id), eq(campaigns.organizationId, actor.organizationId)));
    if (!c) throw notFound("Campaign");
    if (c.status !== "draft") throw precondition("Sent campaigns are kept as a record.");
    await tx.delete(campaigns).where(eq(campaigns.id, c.id));
  },
});

// ---------- Unsubscribe links ----------

const secret = () => process.env.BETTER_AUTH_SECRET ?? "dev-secret";
const sign = (payload: string) => createHmac("sha256", secret()).update(`unsub:${payload}`).digest("base64url").slice(0, 32);

export function unsubscribeToken(customerId: string, channel: "email" | "sms") {
  const payload = `${customerId}.${channel}`;
  return `${Buffer.from(payload).toString("base64url")}.${sign(payload)}`;
}

export function unsubscribeUrl(customerId: string, channel: "email" | "sms") {
  return `${appUrl()}/u/${unsubscribeToken(customerId, channel)}`;
}

function readToken(token: string) {
  const [p, s] = token.split(".");
  if (!p || !s) return null;
  const payload = Buffer.from(p, "base64url").toString();
  const expected = sign(payload);
  if (s.length !== expected.length || !timingSafeEqual(Buffer.from(s), Buffer.from(expected))) return null;
  const [customerId, channel] = payload.split(".");
  if (!/^[0-9a-f-]{36}$/.test(customerId) || (channel !== "email" && channel !== "sms")) return null;
  return { customerId, channel: channel as "email" | "sms" };
}

export async function unsubscribeInfo(token: string) {
  const t = readToken(token);
  if (!t) return null;
  const [c] = await systemDb().select({ c: customers, orgName: organizations.name }).from(customers).innerJoin(organizations, eq(organizations.id, customers.organizationId)).where(eq(customers.id, t.customerId));
  if (!c) return null;
  return { channel: t.channel, orgName: c.orgName, subscribed: t.channel === "email" ? c.c.emailOptIn : c.c.smsOptIn };
}

/** Takes effect immediately (CASL allows up to 10 business days). */
export async function unsubscribe(token: string) {
  const t = readToken(token);
  if (!t) return false;
  const db = systemDb();
  const [c] = await db
    .update(customers)
    .set(t.channel === "email" ? { emailOptIn: false, marketingConsentAt: null, marketingConsentSource: "Unsubscribed by email link" } : { smsOptIn: false })
    .where(eq(customers.id, t.customerId))
    .returning({ org: customers.organizationId });
  if (c) await db.execute(sql`insert into domain_events (organization_id, type, entity_type, entity_id, payload) values (${c.org}, 'customer.unsubscribed', 'customer', ${t.customerId}, ${JSON.stringify({ channel: t.channel })}::jsonb)`);
  return !!c;
}

// ---------- Sending (cron) ----------

function footerHtml(org: typeof organizations.$inferSelect, customerId: string) {
  const addr = [org.addressLine1, org.city, org.province, org.postalCode].filter(Boolean).join(", ");
  return `<hr style="border:none;border-top:1px solid #eee;margin:24px 0 12px"><p style="color:#888;font-size:12px;line-height:1.5">${escapeHtml(org.legalName ?? org.name)}${addr ? ` · ${escapeHtml(addr)}` : ""}${org.phone ? ` · ${escapeHtml(org.phone)}` : ""}<br>You're getting this because you're a customer of ${escapeHtml(org.name)} or asked to hear from us. <a href="${unsubscribeUrl(customerId, "email")}">Unsubscribe</a></p>`;
}

/** Starts due scheduled campaigns and sends the next batch of every sending campaign. */
export async function processCampaigns(now = new Date(), batch = 40) {
  const db = systemDb();
  const due = await db.select().from(campaigns).where(and(eq(campaigns.status, "scheduled"), sql`${campaigns.scheduledAt} <= ${now.toISOString()}`));
  for (const c of due) await snapshot(c, db);
  const active = await db.select({ c: campaigns, org: organizations }).from(campaigns).innerJoin(organizations, eq(organizations.id, campaigns.organizationId)).where(eq(campaigns.status, "sending"));
  const summary = { sent: 0, failed: 0 };
  for (const { c, org } of active) {
    const claimed = await db.execute<{ id: string }>(sql`
      update campaign_recipients set status = 'queued', detail = 'sending'
      where id in (select id from campaign_recipients where campaign_id = ${c.id} and status = 'queued' and detail is null order by created_at limit ${batch} for update skip locked)
      returning id`);
    const recips = claimed.length ? await db.select({ r: campaignRecipients, cust: customers }).from(campaignRecipients).innerJoin(customers, eq(customers.id, campaignRecipients.customerId)).where(inArray(campaignRecipients.id, claimed.map((x) => x.id))) : [];
    for (const { r, cust } of recips) {
      const set = (status: "sent" | "failed" | "not_sent" | "skipped", detail: string | null) => db.update(campaignRecipients).set({ status, detail, sentAt: status === "sent" ? new Date() : null }).where(eq(campaignRecipients.id, r.id));
      // Re-check consent at send time: someone may have unsubscribed after the campaign was planned.
      if (c.channel === "sms" ? !cust.smsOptIn : !cust.emailOptIn) {
        await set("skipped", "Opted out before sending");
        continue;
      }
      const vars = { first_name: cust.firstName ?? cust.displayName.split(" ")[0], company: org.name };
      if (c.channel === "sms") {
        const res = await sendSms(systemActor(org), { customerId: cust.id, body: `${renderTemplate(c.smsBody ?? "", vars)} Reply STOP to opt out.`, category: "campaign" });
        if (res.ok && (res.data.status === "sent" || res.data.status === "queued")) {
          await set("sent", null);
          summary.sent++;
        } else {
          await set(res.ok && res.data.status === "not_sent" ? "not_sent" : "failed", res.ok ? (res.data.error ?? res.data.status) : res.error.message);
          summary.failed++;
        }
      } else {
        const text = renderTemplate(c.emailBody ?? "", vars);
        const m = await sendEmail({
          organizationId: org.id,
          to: r.address,
          subject: renderTemplate(c.emailSubject ?? c.name, vars),
          category: "campaign",
          entityType: "campaign",
          entityId: c.id,
          html: emailLayout({ businessName: org.name, heading: renderTemplate(c.emailSubject ?? c.name, vars), bodyHtml: text.split(/\n{2,}/).map((p) => `<p>${escapeHtml(p).replace(/\n/g, "<br>")}</p>`).join("") + footerHtml(org, cust.id) }),
          text: `${text}\n\nUnsubscribe: ${unsubscribeUrl(cust.id, "email")}`,
        });
        if (m.status === "sent") {
          await set("sent", null);
          summary.sent++;
        } else {
          await set(m.status === "not_sent" ? "not_sent" : "failed", m.error ?? m.status);
          summary.failed++;
        }
      }
    }
    const [{ left }] = await db.select({ left: sql<number>`count(*)::int` }).from(campaignRecipients).where(and(eq(campaignRecipients.campaignId, c.id), eq(campaignRecipients.status, "queued")));
    if (left === 0) await db.update(campaigns).set({ status: "sent", finishedAt: new Date() }).where(eq(campaigns.id, c.id));
  }
  return summary;
}

// ---------- Queries ----------

export async function listCampaigns(actor: Actor) {
  return query(actor, "marketing.view", (tx) =>
    tx
      .select({
        c: campaigns,
        sent: sql<number>`(select count(*)::int from campaign_recipients r where r.campaign_id = ${q(campaigns.id)} and r.status = 'sent')`,
        failed: sql<number>`(select count(*)::int from campaign_recipients r where r.campaign_id = ${q(campaigns.id)} and r.status in ('failed','not_sent'))`,
      })
      .from(campaigns)
      .where(eq(campaigns.organizationId, actor.organizationId))
      .orderBy(desc(campaigns.createdAt)),
  );
}

export async function getCampaign(actor: Actor, id: string) {
  return query(actor, "marketing.view", async (tx) => {
    const [c] = await tx.select().from(campaigns).where(and(eq(campaigns.id, id), eq(campaigns.organizationId, actor.organizationId)));
    if (!c) throw notFound("Campaign");
    const recipients = await tx.select({ r: campaignRecipients, name: customers.displayName }).from(campaignRecipients).innerJoin(customers, eq(customers.id, campaignRecipients.customerId)).where(eq(campaignRecipients.campaignId, id)).orderBy(asc(customers.displayName)).limit(2000);
    return { c, recipients };
  });
}

export async function customerTags(actor: Actor) {
  return query(actor, "marketing.view", async (tx) => {
    const rows = await tx.execute<{ tag: string }>(sql`select distinct unnest(tags) as tag from customers where organization_id = ${actor.organizationId} and deleted_at is null order by 1`);
    return rows.map((r) => r.tag);
  });
}
