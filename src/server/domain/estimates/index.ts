import "server-only";
import { createHash } from "node:crypto";
import { z } from "zod";
import { addDays, format } from "date-fns";
import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, or, sql, type SQL } from "drizzle-orm";
import { systemDb, type Tx } from "@/server/db/client";
import { addresses, customers, estimateItems, estimates, jobs, leads, organizations, signatures, user } from "@/server/db/schema";
import { generateToken } from "@/server/auth/tokens";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { escapeHtml } from "@/lib/html";
import { formatMoney } from "@/lib/money";
import { defineCommand, query, type CommandContext } from "../_core/command";
import { systemActor, type Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { nextNumber } from "../_core/sequences";
import { boolish, optText, uuidOrNull } from "../_core/schemas";
import { createJobInTx, discountInput, lineItemInput, normalizeDiscount, totalsFor } from "../jobs";
import { convertLead } from "../leads";
import { addMinutes } from "date-fns";
import { assertOnlineWindowOpen, loadSchedulingRules, onlineBookingDays, onlineBookingRules } from "../scheduling";
import { appUrl } from "@/lib/app-url";

const EDITABLE = ["draft", "sent", "viewed"] as const;

export const estimateInput = z
  .object({
    customerId: uuidOrNull,
    leadId: uuidOrNull,
    addressId: uuidOrNull,
    title: optText(200),
    message: optText(5000),
    terms: optText(10000),
    validUntil: z.union([z.iso.date(), z.literal(""), z.null()]).optional().transform((v) => v || null),
    items: z.array(lineItemInput).min(1, "Add at least one service").max(100),
    discount: discountInput,
    allowSelfBooking: boolish.default(true),
    minNoticeHours: z.coerce.number().int().min(0).max(24 * 60).optional().nullable(),
    salespersonId: uuidOrNull,
  })
  .refine((v) => v.customerId || v.leadId, { message: "Choose a customer or lead", path: ["customerId"] });

async function orgDefaults(tx: Tx, orgId: string) {
  const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, orgId));
  return org.settings;
}

async function writeItems(tx: Tx, orgId: string, estimateId: string, items: z.output<typeof lineItemInput>[], lineTotals: number[]) {
  await tx.delete(estimateItems).where(eq(estimateItems.estimateId, estimateId));
  await tx.insert(estimateItems).values(
    items.map((i, idx) => ({
      organizationId: orgId,
      estimateId,
      serviceId: i.serviceId,
      name: i.name,
      description: i.description,
      quantity: i.quantity,
      unitPriceCents: i.unitPriceCents,
      taxRateBps: i.taxRateBps,
      optional: i.optional,
      selected: i.optional ? i.selected : true,
      durationMinutes: i.durationMinutes,
      lineTotalCents: lineTotals[idx],
      sortOrder: idx,
    })),
  );
}

async function assertParties(tx: Tx, orgId: string, input: { customerId: string | null; leadId: string | null; addressId: string | null }) {
  if (input.customerId) {
    const [c] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.id, input.customerId), eq(customers.organizationId, orgId), isNull(customers.deletedAt)));
    if (!c) throw notFound("Customer");
    if (input.addressId) {
      const [a] = await tx.select({ id: addresses.id }).from(addresses).where(and(eq(addresses.id, input.addressId), eq(addresses.customerId, c.id), isNull(addresses.deletedAt)));
      if (!a) throw invalid("That address doesn't belong to this customer.", { addressId: ["Choose one of the customer's addresses"] });
    }
  } else if (input.leadId) {
    const [l] = await tx.select({ id: leads.id }).from(leads).where(and(eq(leads.id, input.leadId), eq(leads.organizationId, orgId), isNull(leads.deletedAt)));
    if (!l) throw notFound("Lead");
  }
}

export const createEstimate = defineCommand({
  name: "estimates.create",
  permission: "estimates.create",
  input: estimateInput,
  run: async ({ tx, actor, emit }, input) => {
    await assertParties(tx, actor.organizationId, input);
    let addressId = input.addressId;
    if (input.customerId && !addressId) {
      const [a] = await tx.select({ id: addresses.id }).from(addresses).where(and(eq(addresses.customerId, input.customerId), isNull(addresses.deletedAt))).orderBy(desc(addresses.isPrimary)).limit(1);
      addressId = a?.id ?? null;
    }
    const settings = await orgDefaults(tx, actor.organizationId);
    const disc = normalizeDiscount(input.discount);
    const totals = totalsFor(input.items, disc.calc);
    const number = await nextNumber(tx, actor.organizationId, "estimate");
    const duration = input.items.reduce((s, i) => s + (i.durationMinutes ?? 0), 0) || null;
    const [row] = await tx
      .insert(estimates)
      .values({
        organizationId: actor.organizationId,
        number,
        customerId: input.customerId,
        leadId: input.leadId,
        addressId,
        title: input.title,
        message: input.message,
        terms: input.terms ?? (settings.documents?.estimateTerms || settings.confirmationTerms || null),
        validUntil: input.validUntil ?? format(addDays(new Date(), settings.estimateValidDays ?? 30), "yyyy-MM-dd"),
        discountType: disc.type,
        discountValue: disc.stored,
        subtotalCents: totals.subtotalCents,
        discountCents: totals.discountCents,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
        allowSelfBooking: input.allowSelfBooking,
        minNoticeHours: input.minNoticeHours ?? settings.minBookingNoticeHours ?? 24,
        estimatedDurationMinutes: duration,
        publicToken: generateToken(24),
        salespersonId: input.salespersonId ?? actor.userId,
        createdBy: actor.userId,
      })
      .returning({ id: estimates.id, number: estimates.number });
    await writeItems(tx, actor.organizationId, row.id, input.items, totals.lineTotals);
    await emit({ type: "estimate.created", entityType: "estimate", entityId: row.id, payload: { number, totalCents: totals.totalCents } });
    return row;
  },
});

export const updateEstimate = defineCommand({
  name: "estimates.update",
  permission: "estimates.edit",
  input: estimateInput.and(z.object({ id: z.uuid() })),
  run: async ({ tx, actor, emit }, input) => {
    const [cur] = await tx.select().from(estimates).where(and(eq(estimates.id, input.id), eq(estimates.organizationId, actor.organizationId), isNull(estimates.deletedAt)));
    if (!cur) throw notFound("Estimate");
    if (!(EDITABLE as readonly string[]).includes(cur.status)) throw precondition(`An ${cur.status} estimate can't be edited. Duplicate it instead.`);
    await assertParties(tx, actor.organizationId, input);
    const disc = normalizeDiscount(input.discount);
    const totals = totalsFor(input.items, disc.calc);
    await tx
      .update(estimates)
      .set({
        customerId: input.customerId,
        leadId: input.leadId,
        addressId: input.addressId ?? cur.addressId,
        title: input.title,
        message: input.message,
        terms: input.terms,
        validUntil: input.validUntil ?? cur.validUntil,
        discountType: disc.type,
        discountValue: disc.stored,
        subtotalCents: totals.subtotalCents,
        discountCents: totals.discountCents,
        taxCents: totals.taxCents,
        totalCents: totals.totalCents,
        allowSelfBooking: input.allowSelfBooking,
        minNoticeHours: input.minNoticeHours ?? cur.minNoticeHours,
        estimatedDurationMinutes: input.items.reduce((s, i) => s + (i.durationMinutes ?? 0), 0) || null,
        salespersonId: input.salespersonId ?? cur.salespersonId,
      })
      .where(eq(estimates.id, cur.id));
    await writeItems(tx, actor.organizationId, cur.id, input.items, totals.lineTotals);
    await emit({ type: "estimate.updated", entityType: "estimate", entityId: cur.id });
  },
});

export const markEstimateSent = defineCommand({
  name: "estimates.markSent",
  permission: "estimates.send",
  input: z.object({ id: z.uuid(), channel: z.enum(["email", "sms", "manual"]).default("manual") }),
  run: async ({ tx, actor, emit }, input) => {
    const [cur] = await tx.select().from(estimates).where(and(eq(estimates.id, input.id), eq(estimates.organizationId, actor.organizationId), isNull(estimates.deletedAt)));
    if (!cur) throw notFound("Estimate");
    if (!(EDITABLE as readonly string[]).includes(cur.status)) throw precondition("This estimate has already been answered.");
    await tx.update(estimates).set({ status: cur.status === "draft" ? "sent" : cur.status, sentAt: new Date() }).where(eq(estimates.id, cur.id));
    await emit({ type: "estimate.sent", entityType: "estimate", entityId: cur.id, payload: { channel: input.channel, customerId: cur.customerId, leadId: cur.leadId } });
  },
});

export function estimatePublicUrl(token: string) {
  return `${appUrl()}/p/estimate/${token}`;
}

/** Email the estimate. Only marks it sent if the email provider accepted it. */
export async function sendEstimateEmail(actor: Actor, id: string, opts: { to?: string; note?: string } = {}) {
  const est = await getEstimate(actor, id);
  const to = opts.to ?? est.recipientEmail;
  if (!to) return { ok: false as const, error: { code: "VALIDATION" as const, message: "This customer has no email address." } };
  const url = estimatePublicUrl(est.estimate.publicToken);
  const mail = await sendEmail({
    organizationId: actor.organizationId,
    to,
    subject: `Estimate #${est.estimate.number} from ${actor.organizationName}`,
    category: "estimate",
    entityType: "estimate",
    entityId: id,
    html: emailLayout({
      businessName: actor.organizationName,
      heading: `Your estimate is ready`,
      bodyHtml: `<p>Hi ${escapeHtml(est.recipientName.split(" ")[0] ?? "")},</p>${opts.note ? `<p>${escapeHtml(opts.note)}</p>` : ""}<p>Here's estimate #${est.estimate.number} for <strong>${formatMoney(est.estimate.totalCents)}</strong>. You can review it, choose optional services, accept it online${est.estimate.allowSelfBooking ? " and pick a time that works for you" : ""}.</p>`,
      action: { label: "View estimate", url },
    }),
    text: `Estimate #${est.estimate.number}: ${url}`,
  });
  if (mail.status !== "sent") {
    return { ok: false as const, error: { code: "PRECONDITION" as const, message: mail.status === "not_sent" ? "Email isn't connected, so nothing was sent. Copy the link and send it yourself, then mark it sent." : `The email failed: ${mail.error}` } };
  }
  const res = await markEstimateSent(actor, { id, channel: "email" });
  return res.ok ? { ok: true as const, data: { url } } : res;
}

export const deleteEstimate = defineCommand({
  name: "estimates.delete",
  permission: "estimates.delete",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [cur] = await tx.select().from(estimates).where(and(eq(estimates.id, input.id), eq(estimates.organizationId, actor.organizationId), isNull(estimates.deletedAt)));
    if (!cur) throw notFound("Estimate");
    if (cur.status === "accepted" || cur.status === "converted") throw precondition("Accepted estimates are kept as a record and can't be deleted.");
    await tx.update(estimates).set({ deletedAt: new Date() }).where(eq(estimates.id, cur.id));
  },
});

export const duplicateEstimate = defineCommand({
  name: "estimates.duplicate",
  permission: "estimates.create",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [cur] = await tx.select().from(estimates).where(and(eq(estimates.id, input.id), eq(estimates.organizationId, actor.organizationId)));
    if (!cur) throw notFound("Estimate");
    const items = await tx.select().from(estimateItems).where(eq(estimateItems.estimateId, cur.id)).orderBy(asc(estimateItems.sortOrder));
    const number = await nextNumber(tx, actor.organizationId, "estimate");
    const settings = await orgDefaults(tx, actor.organizationId);
    const { id: _id, number: _n, publicToken: _t, ...rest } = cur;
    void _id;
    void _n;
    void _t;
    const [row] = await tx
      .insert(estimates)
      .values({
        ...rest,
        number,
        status: "draft",
        publicToken: generateToken(24),
        sentAt: null,
        viewedAt: null,
        acceptedAt: null,
        declinedAt: null,
        declineReason: null,
        signatureId: null,
        jobId: null,
        validUntil: format(addDays(new Date(), settings.estimateValidDays ?? 30), "yyyy-MM-dd"),
        createdBy: actor.userId,
        createdAt: new Date(),
        updatedAt: new Date(),
      })
      .returning({ id: estimates.id, number: estimates.number });
    if (items.length) {
      await tx.insert(estimateItems).values(items.map(({ id: _i, estimateId: _e, ...it }) => ({ ...it, estimateId: row.id, selected: it.optional ? false : true })));
    }
    return row;
  },
});

/** Staff records a verbal/in-person acceptance and creates the job. */
export const acceptEstimateByStaff = defineCommand({
  name: "estimates.acceptByStaff",
  permission: "jobs.create",
  input: z.object({ id: z.uuid(), selectedOptionalIds: z.array(z.uuid()).default([]) }),
  run: async (ctx, input) => acceptInTx(ctx, input.id, { selectedOptionalIds: input.selectedOptionalIds, signature: null, slot: null, byStaff: true }),
});

/**
 * Shared acceptance: locks the estimate row, records optional selections and the signature (if any),
 * converts a lead to a customer if needed, and creates the job (scheduled if a slot was chosen).
 */
async function acceptInTx(
  ctx: CommandContext,
  estimateId: string,
  p: { selectedOptionalIds: string[]; signature: { name: string; email: string | null; imageData: string | null; ip: string | null; userAgent: string | null } | null; slot: Date | null; byStaff: boolean },
) {
  const { tx, actor, emit } = ctx;
  const [est] = await tx.execute<{ id: string }>(sql`select id from estimates where id = ${estimateId} and organization_id = ${actor.organizationId} for update`);
  if (!est) throw notFound("Estimate");
  const [cur] = await tx.select().from(estimates).where(eq(estimates.id, estimateId));
  if (cur.status === "accepted" || cur.status === "converted") return { jobId: cur.jobId, alreadyAccepted: true };
  if (cur.status === "declined") throw precondition("This estimate was declined. Ask for a new one.");
  if (cur.validUntil && cur.validUntil < format(new Date(), "yyyy-MM-dd") && !p.byStaff) throw precondition("This estimate has expired. Ask for an updated one.");

  const items = await tx.select().from(estimateItems).where(eq(estimateItems.estimateId, cur.id)).orderBy(asc(estimateItems.sortOrder));
  const selected = new Set(p.selectedOptionalIds);
  for (const it of items) if (it.optional) await tx.update(estimateItems).set({ selected: selected.has(it.id) }).where(eq(estimateItems.id, it.id));
  const lineInputs = items.map((i) => ({
    serviceId: i.serviceId,
    name: i.name,
    description: i.description,
    quantity: Number(i.quantity),
    unitPriceCents: i.unitPriceCents,
    taxRateBps: i.taxRateBps,
    durationMinutes: i.durationMinutes,
    optional: i.optional,
    selected: i.optional ? selected.has(i.id) : true,
  }));
  const disc = cur.discountType === "amount" ? { type: "amount" as const, cents: cur.discountValue } : cur.discountType === "percent" ? { type: "percent" as const, bps: cur.discountValue } : null;
  const totals = totalsFor(lineInputs, disc);

  // Lead → customer
  let customerId = cur.customerId;
  let addressId = cur.addressId;
  if (!customerId && cur.leadId) {
    const conv = await convertLead.inTx(ctx, { id: cur.leadId, existingCustomerId: null });
    customerId = conv.customerId;
    addressId = conv.addressId ?? null;
  }
  if (!customerId) throw precondition("This estimate isn't linked to a customer.");

  let signatureId: string | null = null;
  if (p.signature) {
    const docHash = createHash("sha256")
      .update(JSON.stringify({ number: cur.number, items: lineInputs, totals: totals.totalCents, terms: cur.terms }))
      .digest("hex");
    const [sig] = await tx
      .insert(signatures)
      .values({ organizationId: actor.organizationId, entityType: "estimate", entityId: cur.id, signerName: p.signature.name, signerEmail: p.signature.email, imageData: p.signature.imageData, documentHash: docHash, ip: p.signature.ip, userAgent: p.signature.userAgent })
      .returning({ id: signatures.id });
    signatureId = sig.id;
  }

  // A customer's pick online is a request: the job waits, unscheduled, until the business confirms it.
  let requested: { start: Date; end: Date; windowMinutes: number } | null = null;
  if (p.slot && !p.byStaff) {
    const duration = cur.estimatedDurationMinutes ?? (lineInputs.filter((i) => i.selected).reduce((s, i) => s + (i.durationMinutes ?? 0), 0) || 60);
    if (!(await assertOnlineWindowOpen(tx, actor.organizationId, p.slot, duration, cur.minNoticeHours))) {
      throw precondition("Sorry, that time was just taken. Please pick another.");
    }
    const { windowMinutes } = onlineBookingRules((await loadSchedulingRules(tx, actor.organizationId)).settings);
    requested = { start: p.slot, end: addMinutes(p.slot, duration), windowMinutes };
  }

  const job = await createJobInTx(
    ctx,
    {
      customerId,
      addressId,
      title: cur.title,
      items: lineInputs,
      discount: cur.discountType === "amount" ? { type: "amount", value: cur.discountValue / 100 } : cur.discountType === "percent" ? { type: "percent", value: cur.discountValue / 100 } : { type: "none", value: 0 },
      salespersonId: cur.salespersonId,
      instructions: null,
      internalNotes: null,
      indicators: [],
      customFields: undefined,
      estimateId: cur.id,
      servicePlanVisitId: null,
      startsAt: requested ? null : p.slot,
      durationMinutes: cur.estimatedDurationMinutes,
      assigneeIds: [],
      crewId: null,
      override: p.byStaff,
    },
    { strict: false, minNoticeHours: null },
  );
  if (requested) {
    await tx
      .update(jobs)
      .set({ onlineRequestStatus: "pending", onlineRequestedAt: new Date(), requestedStart: requested.start, requestedEnd: requested.end, arrivalWindowMinutes: requested.windowMinutes })
      .where(eq(jobs.id, job.id));
    await emit({ type: "job.booking_requested", entityType: "job", entityId: job.id, payload: { customerId, start: requested.start.toISOString(), windowMinutes: requested.windowMinutes } });
  }

  await tx
    .update(estimates)
    .set({
      status: "accepted",
      acceptedAt: new Date(),
      signatureId,
      jobId: job.id,
      customerId,
      addressId,
      subtotalCents: totals.subtotalCents,
      discountCents: totals.discountCents,
      taxCents: totals.taxCents,
      totalCents: totals.totalCents,
    })
    .where(eq(estimates.id, cur.id));
  await emit({ type: "estimate.accepted", entityType: "estimate", entityId: cur.id, payload: { jobId: job.id, customerId, totalCents: totals.totalCents, selfBooked: !!p.slot, byStaff: p.byStaff } });
  return { jobId: job.id, alreadyAccepted: false, request: requested ? { start: requested.start.toISOString(), windowMinutes: requested.windowMinutes } : null };
}

// ---------- Public (customer-facing) ----------

async function publicContext(token: string) {
  const db = systemDb();
  const [row] = await db
    .select({ estimate: estimates, org: organizations })
    .from(estimates)
    .innerJoin(organizations, eq(organizations.id, estimates.organizationId))
    .where(and(eq(estimates.publicToken, token), isNull(estimates.deletedAt)));
  return row ?? null;
}

/** The estimate a public link points to (id only, no side effects), for files shown on the online quote. */
export async function publicEstimateId(token: string) {
  return (await publicContext(token))?.estimate.id ?? null;
}

export async function getPublicEstimate(token: string) {
  const ctx = await publicContext(token);
  if (!ctx) return null;
  const { estimate: e, org } = ctx;
  const db = systemDb();
  const [items, recipient, address] = await Promise.all([
    db.select().from(estimateItems).where(eq(estimateItems.estimateId, e.id)).orderBy(asc(estimateItems.sortOrder)),
    e.customerId
      ? db.select({ name: customers.displayName, email: customers.email }).from(customers).where(eq(customers.id, e.customerId)).then((r) => r[0])
      : db.select({ name: leads.displayName, email: leads.email }).from(leads).where(eq(leads.id, e.leadId!)).then((r) => r[0]),
    e.addressId ? db.select().from(addresses).where(eq(addresses.id, e.addressId)).then((r) => r[0] ?? null) : Promise.resolve(null),
  ]);
  if (!e.viewedAt && e.status === "sent") {
    const sys = systemActor(org);
    await markViewed.orThrow(sys, { id: e.id });
  }
  const expired = !!e.validUntil && e.validUntil < format(new Date(), "yyyy-MM-dd") && !["accepted", "converted", "declined"].includes(e.status);
  // Where an online time request stands, for when the customer opens the link again.
  const [bj] = e.jobId ? await db.select({ status: jobs.status, startsAt: jobs.startsAt, request: jobs.onlineRequestStatus, requestedStart: jobs.requestedStart, windowMinutes: jobs.arrivalWindowMinutes }).from(jobs).where(eq(jobs.id, e.jobId)) : [];
  const booking = bj?.request ? { request: bj.request, start: (bj.request === "confirmed" ? bj.startsAt : bj.requestedStart)?.toISOString() ?? null, windowMinutes: bj.windowMinutes } : null;
  return { estimate: e, org, items, recipient, address, expired, booking };
}

const markViewed = defineCommand({
  name: "estimates.markViewed",
  permission: null,
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, emit }, input) => {
    const res = await tx.update(estimates).set({ status: "viewed", viewedAt: new Date() }).where(and(eq(estimates.id, input.id), eq(estimates.status, "sent"))).returning({ id: estimates.id, customerId: estimates.customerId });
    if (res.length) await emit({ type: "estimate.viewed", entityType: "estimate", entityId: input.id, payload: { customerId: res[0].customerId } });
  },
});

export async function publicAvailableSlots(token: string, days = 14) {
  const ctx = await publicContext(token);
  if (!ctx || !ctx.estimate.allowSelfBooking) return { windowMinutes: 0, days: [] };
  const db = systemDb();
  const items = await db.select().from(estimateItems).where(eq(estimateItems.estimateId, ctx.estimate.id));
  const duration = ctx.estimate.estimatedDurationMinutes ?? items.reduce((s, i) => s + (i.durationMinutes ?? 0), 0) ?? 60;
  // Where the work is, to offer the days (and the windows in them) when the crew is already close by.
  const where = ctx.estimate.addressId
    ? await db.select({ lat: addresses.lat, lng: addresses.lng }).from(addresses).where(and(eq(addresses.id, ctx.estimate.addressId), isNull(addresses.deletedAt))).then((r) => r[0])
    : ctx.estimate.customerId
      ? await db
          .select({ lat: addresses.lat, lng: addresses.lng })
          .from(addresses)
          .where(and(eq(addresses.customerId, ctx.estimate.customerId), isNull(addresses.deletedAt), isNotNull(addresses.lat), isNotNull(addresses.lng)))
          .orderBy(desc(addresses.isPrimary), asc(addresses.createdAt))
          .limit(1)
          .then((r) => r[0])
      : undefined;
  const near = where?.lat != null && where.lng != null ? { lat: where.lat, lng: where.lng } : null;
  return db.transaction((tx) => onlineBookingDays(tx, ctx.org.id, { from: new Date(), days, durationMinutes: duration || 60, minNoticeHours: ctx.estimate.minNoticeHours, near }));
}

export const publicAcceptInput = z.object({
  token: z.string().min(10),
  signerName: z.string().trim().min(2, "Type your full name").max(120),
  signerEmail: z.union([z.email(), z.literal("")]).optional().transform((v) => v || null),
  signatureImage: z
    .string()
    .max(200_000, "Signature is too large")
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, "Draw your signature")
    .optional()
    .nullable(),
  agree: z.literal(true, { error: "Please agree to the terms" }),
  selectedOptionalIds: z.array(z.uuid()).default([]),
  slot: z.union([z.iso.datetime({ offset: true }), z.literal(""), z.null()]).optional().transform((v) => (v ? new Date(v) : null)),
});

export async function publicAcceptEstimate(raw: z.input<typeof publicAcceptInput>, meta: { ip: string | null; userAgent: string | null }) {
  const input = publicAcceptInput.parse(raw);
  const ctx = await publicContext(input.token);
  if (!ctx) throw notFound("Estimate");
  if (input.slot && !ctx.estimate.allowSelfBooking) throw precondition("Online booking isn't available for this estimate.");
  const sys = systemActor(ctx.org);
  const cmd = defineCommand({
    name: "estimates.acceptPublic",
    permission: null,
    input: z.object({}),
    run: (c) =>
      acceptInTx(c, ctx.estimate.id, {
        selectedOptionalIds: input.selectedOptionalIds,
        signature: { name: input.signerName, email: input.signerEmail, imageData: input.signatureImage ?? null, ip: meta.ip, userAgent: meta.userAgent },
        slot: input.slot,
        byStaff: false,
      }),
  });
  return cmd.orThrow(sys, {});
}

export async function publicDeclineEstimate(token: string, reason: string | null) {
  const ctx = await publicContext(token);
  if (!ctx) throw notFound("Estimate");
  const sys = systemActor(ctx.org);
  const cmd = defineCommand({
    name: "estimates.declinePublic",
    permission: null,
    input: z.object({}),
    run: async ({ tx, emit }) => {
      const res = await tx
        .update(estimates)
        .set({ status: "declined", declinedAt: new Date(), declineReason: reason?.slice(0, 1000) ?? null })
        .where(and(eq(estimates.id, ctx.estimate.id), inArray(estimates.status, ["sent", "viewed", "draft"])))
        .returning({ id: estimates.id });
      if (!res.length) throw precondition("This estimate can no longer be declined.");
      await emit({ type: "estimate.declined", entityType: "estimate", entityId: ctx.estimate.id, payload: { reason } });
    },
  });
  return cmd.orThrow(sys, {});
}

// ---------- Queries ----------

const recipientName = sql<string>`coalesce(${customers.displayName}, ${leads.displayName}, 'Unknown')`;

export async function listEstimates(actor: Actor, f: { q?: string; status?: string[]; customerId?: string; page?: number; pageSize?: number } = {}) {
  const pageSize = Math.min(f.pageSize ?? 50, 200);
  const page = Math.max(1, f.page ?? 1);
  return query(actor, "estimates.view", async (tx) => {
    const conds: (SQL | undefined)[] = [eq(estimates.organizationId, actor.organizationId), isNull(estimates.deletedAt)];
    if (f.status?.length) conds.push(inArray(estimates.status, f.status as never[]));
    if (f.customerId) conds.push(eq(estimates.customerId, f.customerId));
    if (f.q?.trim()) {
      const q = f.q.trim();
      conds.push(or(ilike(customers.displayName, `%${q}%`), ilike(leads.displayName, `%${q}%`), ilike(estimates.title, `%${q}%`), /^\d+$/.test(q) ? eq(estimates.number, Number(q)) : undefined));
    }
    const where = and(...conds);
    const rows = await tx
      .select({
        id: estimates.id,
        number: estimates.number,
        title: estimates.title,
        status: estimates.status,
        totalCents: estimates.totalCents,
        createdAt: estimates.createdAt,
        sentAt: estimates.sentAt,
        validUntil: estimates.validUntil,
        recipientName,
        customerId: estimates.customerId,
        leadId: estimates.leadId,
        createdByName: user.name,
        jobId: estimates.jobId,
      })
      .from(estimates)
      .leftJoin(customers, eq(customers.id, estimates.customerId))
      .leftJoin(leads, eq(leads.id, estimates.leadId))
      .leftJoin(user, eq(user.id, estimates.createdBy))
      .where(where)
      .orderBy(desc(estimates.createdAt))
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    const [{ total }] = await tx
      .select({ total: sql<number>`count(*)::int` })
      .from(estimates)
      .leftJoin(customers, eq(customers.id, estimates.customerId))
      .leftJoin(leads, eq(leads.id, estimates.leadId))
      .where(where);
    const summary = await tx
      .select({ status: estimates.status, n: sql<number>`count(*)::int`, value: sql<number>`coalesce(sum(total_cents),0)::bigint` })
      .from(estimates)
      .where(and(eq(estimates.organizationId, actor.organizationId), isNull(estimates.deletedAt)))
      .groupBy(estimates.status);
    return { rows, total, page, pageSize, summary: summary.map((s) => ({ ...s, value: Number(s.value) })) };
  });
}

export async function getEstimate(actor: Actor, id: string) {
  return query(actor, "estimates.view", async (tx) => {
    const [row] = await tx
      .select({ estimate: estimates, customer: customers, lead: leads, address: addresses, createdByName: user.name })
      .from(estimates)
      .leftJoin(customers, eq(customers.id, estimates.customerId))
      .leftJoin(leads, eq(leads.id, estimates.leadId))
      .leftJoin(addresses, eq(addresses.id, estimates.addressId))
      .leftJoin(user, eq(user.id, estimates.createdBy))
      .where(and(eq(estimates.id, id), eq(estimates.organizationId, actor.organizationId), isNull(estimates.deletedAt)));
    if (!row) throw notFound("Estimate");
    const items = await tx.select().from(estimateItems).where(eq(estimateItems.estimateId, id)).orderBy(asc(estimateItems.sortOrder));
    const sig = row.estimate.signatureId ? (await tx.select().from(signatures).where(eq(signatures.id, row.estimate.signatureId)))[0] : null;
    return {
      ...row,
      items,
      signature: sig ?? null,
      recipientName: row.customer?.displayName ?? row.lead?.displayName ?? "Unknown",
      recipientEmail: row.customer?.email ?? row.lead?.email ?? null,
      recipientPhone: row.customer?.phone ?? row.lead?.phone ?? null,
      publicUrl: estimatePublicUrl(row.estimate.publicToken),
    };
  });
}
