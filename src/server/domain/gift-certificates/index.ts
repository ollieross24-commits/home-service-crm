import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { and, desc, eq, ilike, or, sql, type SQL } from "drizzle-orm";
import { customers, giftCertificateUses, giftCertificates, invoices, organizations, payments } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { appUrl } from "@/lib/app-url";
import { formatMoney } from "@/lib/money";
import { makeCode, normalizeCode, remainingCents, resolveGiftSettings, type GiftCertSettings } from "@/lib/gift-certificates";
import { defineCommand, query } from "../_core/command";
import { invalid, notFound, precondition } from "../_core/errors";
import { moneyInput } from "../_core/schemas";
import { post } from "../ledger";
import { localParts } from "../scheduling";
import { recomputeInvoice } from "../invoices";

export const giftPublicUrl = (token: string) => `${appUrl()}/g/c/${token}`;
export const newToken = () => randomBytes(24).toString("base64url");

const text = (max: number) => z.string().trim().max(max).default("");

// ---------- Settings ----------

const hexColour = z.union([z.literal(""), z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour")]);

const settingsInput = z.object({
  prefix: z.string().trim().max(4).optional(),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour").optional(),
  color2: hexColour.optional(),
  accent: hexColour.optional(),
  background: z.enum(["gradient", "solid"]).optional(),
  font: z.enum(["sans", "serif"]).optional(),
  logoMode: z.enum(["business", "custom", "none"]).optional(),
  showWebsite: z.boolean().optional(),
  step2: z.string().trim().max(120).optional(),
  step3: z.string().trim().max(160).optional(),
  showQr: z.boolean().optional(),
  qrTarget: z.enum(["website", "booking", "custom"]).optional(),
  qrUrl: z.union([z.literal(""), z.string().trim().url("Enter a full web address, starting with https://").max(300)]).optional(),
  qrCaption: z.string().trim().max(80).optional(),
  headline: z.string().trim().max(40).optional(),
  goodToward: z.string().trim().max(90).optional(),
  services: z.string().trim().max(120).optional(),
  tagline: z.string().trim().max(80).optional(),
  terms: z.string().trim().max(160).optional(),
  bookLine: z.string().trim().max(60).optional(),
  signatureLine: z.boolean().optional(),
  signerName: z.string().trim().max(60).optional(),
  online: z
    .object({
      enabled: z.boolean().optional(),
      amounts: z.array(z.number().min(1).max(100000)).max(8).optional(),
      allowCustom: z.boolean().optional(),
      minDollars: z.number().min(1).max(100000).optional(),
      maxDollars: z.number().min(1).max(100000).optional(),
      shippingEnabled: z.boolean().optional(),
      shippingDollars: z.number().min(0).max(500).optional(),
      intro: z.string().trim().max(300).optional(),
    })
    .optional(),
});

export const getGiftSettings = (actor: Parameters<typeof query>[0]) =>
  query(actor, null, async (tx) => {
    const [o] = await tx.select({ name: organizations.name, settings: organizations.settings, currency: organizations.currency }).from(organizations).where(eq(organizations.id, actor.organizationId));
    return { ...resolveGiftSettings(o.settings.giftCertificates, o.name), currency: o.currency };
  });

export const saveGiftSettings = defineCommand({
  name: "giftCertificates.saveSettings",
  permission: "settings.manage",
  input: settingsInput,
  run: async ({ tx, actor }, input) => {
    const [o] = await tx.select({ settings: organizations.settings, name: organizations.name }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const next: GiftCertSettings = { ...(o.settings.giftCertificates ?? {}), ...input, online: { ...(o.settings.giftCertificates?.online ?? {}), ...(input.online ?? {}) } };
    const r = resolveGiftSettings(next, o.name);
    if (r.online.maxDollars < r.online.minDollars) throw invalid("The most can't be less than the least.", { online: ["The most can't be less than the least."] });
    await tx.update(organizations).set({ settings: { ...o.settings, giftCertificates: next } }).where(eq(organizations.id, actor.organizationId));
  },
});

/** Saves (or removes, when null) a logo used only on gift certificates. Takes a data: URL from the browser, resized there first. */
export const setGiftLogo = defineCommand({
  name: "giftCertificates.setLogo",
  permission: "settings.manage",
  input: z.object({ dataUrl: z.string().max(1_500_000).nullable() }),
  run: async ({ tx, actor }, input) => {
    if (!input.dataUrl) {
      await tx.update(organizations).set({ giftLogoData: null, giftLogoType: null }).where(eq(organizations.id, actor.organizationId));
      return { custom: false };
    }
    const m = input.dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) throw invalid("Choose a PNG, JPG or WebP image.");
    const bytes = Buffer.from(m[2], "base64");
    if (bytes.byteLength > 1_000_000) throw invalid("That logo is too big. Try a smaller image.");
    // The file must really be the image type it claims.
    const type = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? "image/png" : bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP" ? "image/webp" : null;
    if (!type) throw invalid("That file isn't a PNG, JPG or WebP image.");
    await tx.update(organizations).set({ giftLogoData: m[2], giftLogoType: type }).where(eq(organizations.id, actor.organizationId));
    return { custom: true };
  },
});

/** The owner's signature for the "Authorized by" line. Same rules as the logo, but smaller. */
export const setGiftSignature = defineCommand({
  name: "giftCertificates.setSignature",
  permission: "settings.manage",
  input: z.object({ dataUrl: z.string().max(700_000).nullable() }),
  run: async ({ tx, actor }, input) => {
    if (!input.dataUrl) {
      await tx.update(organizations).set({ giftSignatureData: null, giftSignatureType: null }).where(eq(organizations.id, actor.organizationId));
      return { signed: false };
    }
    const m = input.dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) throw invalid("Use a PNG, JPG or WebP image.");
    const bytes = Buffer.from(m[2], "base64");
    if (bytes.byteLength > 500_000) throw invalid("That signature image is too big.");
    const type = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? "image/png" : bytes[0] === 0xff && bytes[1] === 0xd8 ? "image/jpeg" : bytes.subarray(0, 4).toString() === "RIFF" && bytes.subarray(8, 12).toString() === "WEBP" ? "image/webp" : null;
    if (!type) throw invalid("That file isn't a PNG, JPG or WebP image.");
    await tx.update(organizations).set({ giftSignatureData: m[2], giftSignatureType: type }).where(eq(organizations.id, actor.organizationId));
    return { signed: true };
  },
});

// ---------- Creating and editing ----------

export async function uniqueCode(prefix: string) {
  const { systemDb } = await import("@/server/db/client");
  const db = systemDb();
  for (let i = 0; i < 12; i++) {
    const code = makeCode(prefix);
    const [hit] = await db.select({ id: giftCertificates.id }).from(giftCertificates).where(eq(giftCertificates.code, code));
    if (!hit) return code;
  }
  throw new Error("Couldn't make a unique certificate number. Try again.");
}

async function assertCustomer(tx: Tx, organizationId: string, customerId: string | null | undefined) {
  if (!customerId) return;
  const [c] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.id, customerId), eq(customers.organizationId, organizationId)));
  if (!c) throw notFound("Customer");
}

export const createGiftCertificate = defineCommand({
  name: "giftCertificates.create",
  permission: "invoices.create",
  input: z.object({
    /** Leave out to make just a number now and add the value later. */
    value: moneyInput.optional(),
    toName: text(80),
    fromName: text(80),
    showNames: z.boolean().default(false),
    message: text(300),
    notes: text(500),
    /** The customer it belongs to, so they see it in their portal. */
    customerId: z.uuid().nullish(),
  }),
  run: async ({ tx, actor, emit }, input) => {
    await assertCustomer(tx, actor.organizationId, input.customerId);
    const [o] = await tx.select({ settings: organizations.settings, name: organizations.name, currency: organizations.currency, tz: organizations.timezone }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const cfg = resolveGiftSettings(o.settings.giftCertificates, o.name);
    if (input.value !== undefined && (input.value < 100 || input.value > 10_000_000)) throw invalid("Enter an amount between $1 and $100,000.", { value: ["Enter an amount between $1 and $100,000."] });
    const withValue = input.value !== undefined;
    const [row] = await tx
      .insert(giftCertificates)
      .values({
        organizationId: actor.organizationId,
        code: await uniqueCode(cfg.prefix),
        customerId: input.customerId ?? null,
        token: newToken(),
        status: withValue ? "active" : "draft",
        valueCents: input.value ?? null,
        currency: o.currency,
        toName: input.toName,
        fromName: input.fromName,
        showNames: input.showNames,
        message: input.message,
        notes: input.notes,
        issuedOn: withValue ? localParts(new Date(), o.tz).date : null,
        source: "manual",
        createdBy: actor.userId,
      })
      .returning({ id: giftCertificates.id, code: giftCertificates.code });
    await emit({ type: "gift_certificate.created", entityType: "gift_certificate", entityId: row.id, payload: { code: row.code, valueCents: input.value ?? null } });
    return row;
  },
});

export const updateGiftCertificate = defineCommand({
  name: "giftCertificates.update",
  permission: "invoices.create",
  input: z.object({
    id: z.uuid(),
    value: moneyInput.optional(),
    toName: z.string().trim().max(80).optional(),
    fromName: z.string().trim().max(80).optional(),
    showNames: z.boolean().optional(),
    message: z.string().trim().max(300).optional(),
    notes: z.string().trim().max(500).optional(),
    /** null takes the link off. */
    customerId: z.uuid().nullish(),
  }),
  run: async ({ tx, actor, emit }, input) => {
    if (input.customerId !== undefined) await assertCustomer(tx, actor.organizationId, input.customerId);
    const [cur] = await tx.select().from(giftCertificates).where(and(eq(giftCertificates.id, input.id), eq(giftCertificates.organizationId, actor.organizationId)));
    if (!cur) throw notFound("Gift certificate");
    const [o] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const set: Partial<typeof giftCertificates.$inferInsert> = {};
    if (input.value !== undefined) {
      if (cur.status === "pending_payment") throw precondition("This one is still being paid for online.");
      if (cur.source === "online" || cur.usedCents > 0) throw precondition("The value can't change once it's been paid for or used.");
      if (input.value < 100 || input.value > 10_000_000) throw invalid("Enter an amount between $1 and $100,000.", { value: ["Enter an amount between $1 and $100,000."] });
      set.valueCents = input.value;
      if (cur.status === "draft") {
        set.status = "active";
        set.issuedOn = localParts(new Date(), o.tz).date;
      }
    }
    for (const k of ["toName", "fromName", "message", "notes"] as const) if (input[k] !== undefined) set[k] = input[k];
    if (input.showNames !== undefined) set.showNames = input.showNames;
    if (input.customerId !== undefined) set.customerId = input.customerId;
    await tx.update(giftCertificates).set(set).where(eq(giftCertificates.id, cur.id));
    await emit({ type: "gift_certificate.updated", entityType: "gift_certificate", entityId: cur.id });
    return { id: cur.id };
  },
});

export const voidGiftCertificate = defineCommand({
  name: "giftCertificates.void",
  permission: "invoices.create",
  input: z.object({ id: z.uuid(), restore: z.boolean().default(false) }),
  run: async ({ tx, actor, emit }, input) => {
    const [cur] = await tx.select().from(giftCertificates).where(and(eq(giftCertificates.id, input.id), eq(giftCertificates.organizationId, actor.organizationId)));
    if (!cur) throw notFound("Gift certificate");
    if (input.restore) {
      if (cur.status !== "void") throw precondition("Only a voided certificate can be restored.");
      const status = cur.valueCents == null ? "draft" : remainingCents(cur) > 0 ? "active" : "used";
      await tx.update(giftCertificates).set({ status }).where(eq(giftCertificates.id, cur.id));
    } else {
      if (cur.status === "pending_payment") throw precondition("This one is still being paid for online.");
      await tx.update(giftCertificates).set({ status: "void" }).where(eq(giftCertificates.id, cur.id));
    }
    await emit({ type: input.restore ? "gift_certificate.restored" : "gift_certificate.voided", entityType: "gift_certificate", entityId: cur.id });
  },
});

export const markGiftShipped = defineCommand({
  name: "giftCertificates.markShipped",
  permission: "invoices.create",
  input: z.object({ id: z.uuid(), shipped: z.boolean().default(true) }),
  run: async ({ tx, actor }, input) => {
    const res = await tx
      .update(giftCertificates)
      .set({ shippedAt: input.shipped ? new Date() : null })
      .where(and(eq(giftCertificates.id, input.id), eq(giftCertificates.organizationId, actor.organizationId), eq(giftCertificates.delivery, "shipped")))
      .returning({ id: giftCertificates.id });
    if (!res.length) throw notFound("Shipped certificate");
  },
});

// ---------- Using a certificate on a bill ----------

/**
 * Takes value off an invoice. The certificate's balance goes down, the invoice records a payment, and the books move
 * the money out of "Gift certificates owed" (a debt to the customer) instead of into the bank.
 */
export const redeemGiftCertificate = defineCommand({
  name: "giftCertificates.redeem",
  permission: "payments.collect",
  input: z.object({ code: z.string().trim().min(1, "Enter the certificate number"), invoiceId: z.uuid(), amount: moneyInput.optional() }),
  run: async ({ tx, actor, emit }, input) => {
    const code = normalizeCode(input.code);
    const [lock] = await tx.execute<{ id: string }>(sql`select id from gift_certificates where code = ${code} and organization_id = ${actor.organizationId} for update`);
    if (!lock) throw invalid("That number isn't one of yours. Check it and try again.", { code: ["Number not found"] });
    const [cert] = await tx.select().from(giftCertificates).where(eq(giftCertificates.id, lock.id));
    if (cert.status === "void") throw precondition("This certificate has been voided.");
    if (cert.status === "draft" || cert.status === "pending_payment") throw precondition(cert.status === "draft" ? "This number has no value yet." : "This one hasn't been paid for yet.");
    const left = remainingCents(cert);
    if (left <= 0) throw precondition("This certificate has already been fully used.");
    const [invLock] = await tx.execute<{ id: string }>(sql`select id from invoices where id = ${input.invoiceId} and organization_id = ${actor.organizationId} for update`);
    if (!invLock) throw notFound("Invoice");
    const [inv] = await tx.select().from(invoices).where(eq(invoices.id, input.invoiceId));
    if (inv.status === "void" || inv.status === "draft") throw precondition(inv.status === "void" ? "This invoice is void." : "Send the invoice first, then take the certificate off it.");
    const balance = inv.totalCents - inv.amountPaidCents;
    if (balance <= 0) throw precondition("This invoice is already paid.");
    const amount = Math.min(input.amount ?? left, left, balance);
    if (amount <= 0) throw invalid("Enter an amount", { amount: ["Enter an amount"] });
    if (input.amount !== undefined && input.amount > Math.min(left, balance)) throw invalid(`The most you can take is ${formatMoney(Math.min(left, balance), cert.currency)}.`, { amount: ["Too much"] });
    const [o] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const [p] = await tx
      .insert(payments)
      .values({ organizationId: actor.organizationId, invoiceId: inv.id, customerId: inv.customerId, provider: "manual", method: "other", status: "succeeded", amountCents: amount, tipCents: 0, reference: `Gift certificate ${cert.code}`, receivedAt: new Date(), recordedBy: actor.userId })
      .returning();
    await post(tx, actor.organizationId, {
      date: localParts(new Date(), o.tz).date,
      memo: `Gift certificate ${cert.code} used on invoice #${inv.number}`,
      sourceType: "payment",
      sourceId: p.id,
      sourceEvent: "succeeded",
      createdBy: actor.userId,
      lines: [
        { account: "gift_certificates", debit: amount },
        { account: "ar", credit: amount },
      ],
    });
    const used = cert.usedCents + amount;
    await tx.update(giftCertificates).set({ usedCents: used, lastUsedAt: new Date(), status: used >= (cert.valueCents ?? 0) ? "used" : "active", customerId: cert.customerId ?? inv.customerId }).where(eq(giftCertificates.id, cert.id));
    const [use] = await tx.insert(giftCertificateUses).values({ organizationId: actor.organizationId, certificateId: cert.id, amountCents: amount, invoiceId: inv.id, createdBy: actor.userId }).returning({ id: giftCertificateUses.id });
    await recomputeInvoice(tx, inv.id);
    const [after] = await tx.select({ total: invoices.totalCents, paid: invoices.amountPaidCents }).from(invoices).where(eq(invoices.id, inv.id));
    await emit({ type: "payment.received", entityType: "payment", entityId: p.id, payload: { invoiceId: inv.id, customerId: inv.customerId, amountCents: amount, tipCents: 0, method: "gift_certificate" } });
    return { useId: use.id, remainingCents: (cert.valueCents ?? 0) - used, amountCents: amount, code: cert.code, currency: cert.currency, invoiceNumber: inv.number, invoiceBalanceCents: after.total - after.paid };
  },
});

/**
 * What would happen if this code were used on this invoice: the certificate's balance, the bill's balance and the most that can be applied.
 * Changes nothing. Used by the "apply a gift certificate" box while the code is typed.
 */
export const previewGiftCode = (actor: Parameters<typeof query>[0], input: { code: string; invoiceId: string }) =>
  query(actor, ["invoices.view", "payments.collect"], async (tx) => {
    const code = normalizeCode(input.code);
    const [inv] = await tx.select({ total: invoices.totalCents, paid: invoices.amountPaidCents, status: invoices.status, number: invoices.number }).from(invoices).where(and(eq(invoices.id, input.invoiceId), eq(invoices.organizationId, actor.organizationId)));
    if (!inv) throw notFound("Invoice");
    const balanceCents = inv.total - inv.paid;
    const [c] = await tx.select().from(giftCertificates).where(and(eq(giftCertificates.code, code), eq(giftCertificates.organizationId, actor.organizationId)));
    if (!c) return { found: false as const, code };
    const left = c.status === "active" ? remainingCents(c) : 0;
    const reason = c.status === "void" ? "This certificate has been voided." : c.status === "draft" ? "This number has no value yet." : c.status === "pending_payment" ? "This one hasn't been paid for yet." : left <= 0 ? "This certificate has already been fully used." : balanceCents <= 0 ? "This invoice is already paid." : null;
    return { found: true as const, code: c.code, currency: c.currency, valueCents: c.valueCents ?? 0, remainingCents: left, toName: c.toName, invoiceBalanceCents: balanceCents, maxCents: reason ? 0 : Math.min(left, balanceCents), reason };
  });

/** Look a certificate up by the number someone reads out, to see its balance before using it. */
export const lookupGiftCertificate = (actor: Parameters<typeof query>[0], rawCode: string) =>
  query(actor, ["invoices.view", "payments.collect"], async (tx) => {
    const code = normalizeCode(rawCode);
    const [c] = await tx.select().from(giftCertificates).where(and(eq(giftCertificates.code, code), eq(giftCertificates.organizationId, actor.organizationId)));
    return c ? { ...c, remainingCents: remainingCents(c) } : null;
  });

// ---------- Reading ----------

export const listGiftCertificates = (actor: Parameters<typeof query>[0], f: { q?: string; status?: string; page?: number } = {}) =>
  query(actor, ["invoices.view", "payments.collect"], async (tx) => {
    const per = 40;
    const conds: (SQL | undefined)[] = [eq(giftCertificates.organizationId, actor.organizationId), sql`${giftCertificates.status} <> 'pending_payment'`];
    if (f.status && f.status !== "all") conds.push(eq(giftCertificates.status, f.status));
    if (f.q?.trim()) {
      const like = `%${f.q.trim().replace(/[%_]/g, "")}%`;
      conds.push(or(ilike(giftCertificates.code, like), ilike(giftCertificates.toName, like), ilike(giftCertificates.fromName, like), ilike(giftCertificates.purchaserName, like), ilike(giftCertificates.purchaserEmail, like)));
    }
    const where = and(...conds);
    const rows = await tx.select().from(giftCertificates).where(where).orderBy(desc(giftCertificates.createdAt)).limit(per).offset(((f.page ?? 1) - 1) * per);
    const [t] = await tx.select({ n: sql<number>`count(*)::int` }).from(giftCertificates).where(where);
    const [s] = await tx
      .select({
        outstanding: sql<number>`coalesce(sum(value_cents - used_cents) filter (where status = 'active'), 0)::bigint`,
        active: sql<number>`count(*) filter (where status = 'active')::int`,
        sold: sql<number>`coalesce(sum(value_cents) filter (where status in ('active','used')), 0)::bigint`,
        toShip: sql<number>`count(*) filter (where delivery = 'shipped' and shipped_at is null and status in ('active','used'))::int`,
      })
      .from(giftCertificates)
      .where(and(eq(giftCertificates.organizationId, actor.organizationId)));
    return { rows, total: t.n, per, stats: { outstandingCents: Number(s.outstanding), active: s.active, soldCents: Number(s.sold), toShip: s.toShip } };
  });

export const getGiftCertificate = (actor: Parameters<typeof query>[0], id: string) =>
  query(actor, ["invoices.view", "payments.collect"], async (tx) => {
    const [c] = await tx.select().from(giftCertificates).where(and(eq(giftCertificates.id, id), eq(giftCertificates.organizationId, actor.organizationId)));
    if (!c) throw notFound("Gift certificate");
    const uses = await tx
      .select({ u: giftCertificateUses, invoiceNumber: invoices.number })
      .from(giftCertificateUses)
      .leftJoin(invoices, eq(invoices.id, giftCertificateUses.invoiceId))
      .where(eq(giftCertificateUses.certificateId, c.id))
      .orderBy(desc(giftCertificateUses.createdAt));
    const [customer] = c.customerId
      ? await tx.select({ id: customers.id, name: customers.displayName, email: customers.email, phone: customers.phone }).from(customers).where(eq(customers.id, c.customerId))
      : [];
    return { cert: c, customer: customer ?? null, uses: uses.map((r) => ({ ...r.u, invoiceNumber: r.invoiceNumber })) };
  });
