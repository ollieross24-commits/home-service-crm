import "server-only";
import { z } from "zod";
import { and, eq, sql } from "drizzle-orm";
import { systemDb, withSystemTenant } from "@/server/db/client";
import { giftCertificates, organizations } from "@/server/db/schema";
import { appUrl } from "@/lib/app-url";
import { escapeHtml } from "@/lib/html";
import { formatMoney } from "@/lib/money";
import { resolveGiftSettings } from "@/lib/gift-certificates";
import { paymentProvider } from "@/server/integrations/payments";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { rateLimit } from "@/server/security/rate-limit";
import { invalid, notFound, precondition } from "../_core/errors";
import { moneyInput } from "../_core/schemas";
import { notifyMembersWithPermission } from "../notifications";
import { cardAccountFor } from "../payments";
import { post } from "../ledger";
import { localParts } from "../scheduling";
import { giftPublicUrl, newToken, uniqueCode } from "./index";
import { loadOrg, renderCertificatePdf } from "./view";

type Org = typeof organizations.$inferSelect;
type Cert = typeof giftCertificates.$inferSelect;

/** What the public buy page needs. Null when the business doesn't exist or hasn't turned online sales on. */
export async function getGiftShop(slug: string) {
  const [org] = await systemDb().select().from(organizations).where(eq(organizations.slug, slug));
  if (!org) return null;
  const s = resolveGiftSettings(org.settings.giftCertificates, org.name);
  return {
    org: { id: org.id, name: org.name, slug: org.slug, currency: org.currency, logoUrl: org.logoData ? `/api/logo/${org.id}` : org.logoUrl, phone: org.phone, email: org.email, website: org.website, country: org.country },
    settings: s,
    open: s.online.enabled && cardAccountFor(org) !== null,
  };
}

const text = (max: number) => z.string().trim().max(max).default("");

const purchaseInput = z.object({
  amount: moneyInput,
  buyerName: z.string().trim().min(1, "Enter your name").max(80),
  buyerEmail: z.string().trim().toLowerCase().email("Enter a valid email"),
  toName: text(80),
  fromName: text(80),
  message: text(300),
  /** The certificate is also emailed straight to the person it's for. */
  recipientEmail: z.union([z.literal(""), z.string().trim().toLowerCase().email("Enter a valid email")]).default(""),
  delivery: z.enum(["digital", "shipped"]).default("digital"),
  ship: z
    .object({ name: text(80), line1: text(120), line2: text(120), city: text(80), province: text(60), postalCode: text(20), country: text(60) })
    .optional(),
  embed: z.boolean().default(false),
});
export type GiftPurchaseInput = z.input<typeof purchaseInput>;

/**
 * Begins a purchase from the public page: saves the certificate as awaiting payment and returns the Stripe checkout link.
 * The certificate only becomes usable once Stripe confirms the payment (see `completeGiftPurchase`).
 */
export async function startGiftPurchase(slug: string, raw: GiftPurchaseInput, meta: { ip: string | null }) {
  const input = purchaseInput.safeParse(raw);
  if (!input.success) {
    const fieldErrors: Record<string, string[]> = {};
    for (const i of input.error.issues) (fieldErrors[String(i.path[0] ?? "form")] ??= []).push(i.message);
    throw invalid(input.error.issues[0]?.message ?? "Check the form and try again.", fieldErrors);
  }
  const d = input.data;
  if (!(await rateLimit(`gift:${meta.ip ?? "unknown"}`, 8, 600))) throw precondition("Too many tries. Please wait a few minutes, or call us.");
  const db = systemDb();
  const [org] = await db.select().from(organizations).where(eq(organizations.slug, slug));
  if (!org) throw notFound("Business");
  const cfg = resolveGiftSettings(org.settings.giftCertificates, org.name);
  if (!cfg.online.enabled) throw precondition("This business isn't selling gift certificates online right now.");
  const acct = cardAccountFor(org);
  const provider = paymentProvider();
  if (!acct || !provider.createGiftCheckout) throw precondition("Online card payments aren't set up yet. Please contact the business.");

  const dollars = d.amount / 100;
  const picked = cfg.online.amounts.includes(dollars);
  const inRange = dollars >= cfg.online.minDollars && dollars <= cfg.online.maxDollars;
  if (!(picked || (cfg.online.allowCustom && inRange))) throw invalid("Choose one of the amounts shown.", { amount: ["Choose one of the amounts shown."] });

  let shipTo: Cert["shipTo"] = null;
  let shippingCents = 0;
  if (d.delivery === "shipped") {
    if (!cfg.online.shippingEnabled) throw precondition("Mailing isn't offered. Choose the digital copy.");
    const a = d.ship;
    if (!a || !a.name || !a.line1 || !a.city || !a.postalCode) throw invalid("Enter the full address to mail it to.", { ship: ["Enter the full address to mail it to."] });
    shipTo = { name: a.name, line1: a.line1, line2: a.line2 || undefined, city: a.city, province: a.province, postalCode: a.postalCode, country: a.country || undefined };
    shippingCents = Math.round(cfg.online.shippingDollars * 100);
  }

  const token = newToken();
  const [row] = await db
    .insert(giftCertificates)
    .values({
      organizationId: org.id,
      code: await uniqueCode(cfg.prefix),
      token,
      status: "pending_payment",
      valueCents: d.amount,
      currency: org.currency,
      toName: d.toName,
      fromName: d.fromName || d.buyerName,
      showNames: Boolean(d.toName || d.fromName || d.message),
      message: d.message,
      source: "online",
      purchaserName: d.buyerName,
      purchaserEmail: d.buyerEmail,
      recipientEmail: d.recipientEmail || null,
      delivery: d.delivery,
      shipTo,
      shippingCents,
      providerAccount: acct.account,
    })
    .returning();

  try {
    const back = `${appUrl()}/g/${org.slug}`;
    const session = await provider.createGiftCheckout({
      organizationId: org.id,
      giftCertificateId: row.id,
      buyerEmail: d.buyerEmail,
      valueCents: d.amount,
      shippingCents,
      currency: org.currency,
      description: `${org.name} gift certificate`,
      shippingDescription: "Mailed to your address",
      successUrl: `${back}/thanks?c=${token}${d.embed ? "&embed=1" : ""}`,
      cancelUrl: d.embed ? `${back}?embed=1` : back,
      stripeAccount: acct.account,
    });
    await db.update(giftCertificates).set({ checkoutRef: session.ref }).where(eq(giftCertificates.id, row.id));
    return { url: session.url };
  } catch (e) {
    await db.delete(giftCertificates).where(eq(giftCertificates.id, row.id));
    throw e;
  }
}

/**
 * Stripe says the payment went through: the certificate becomes usable, the sale is booked, and the buyer gets their copy.
 * Safe to call again for the same payment: only the first call does anything.
 */
export async function completeGiftPurchase(ev: { giftCertificateId: string; account: string | null; paymentRef: string; checkoutRef: string | null; amountCents: number; currency?: string | null; at: Date }): Promise<string | null> {
  const db = systemDb();
  const [found] = await db.select().from(giftCertificates).where(eq(giftCertificates.id, ev.giftCertificateId));
  if (!found) return null;
  // Only the Stripe account this sale was started on may confirm it.
  if ((found.providerAccount ?? null) !== ev.account) return null;
  const orgId = found.organizationId;
  const done = await withSystemTenant({ organizationId: orgId }, async (tx) => {
    const [lock] = await tx.execute<{ id: string }>(sql`select id from gift_certificates where id = ${found.id} and organization_id = ${orgId} for update`);
    if (!lock) return null;
    const [c] = await tx.select().from(giftCertificates).where(eq(giftCertificates.id, found.id));
    if (c.status !== "pending_payment") return null;
    // Only this sale's own checkout may confirm it, and only if it really brought in the full price in the right currency.
    const owed = (c.valueCents ?? 0) + c.shippingCents;
    const wrongSession = !!(c.checkoutRef && ev.checkoutRef && c.checkoutRef !== ev.checkoutRef);
    const wrongCurrency = !!(ev.currency && ev.currency.toLowerCase() !== c.currency.toLowerCase());
    if (wrongSession || wrongCurrency || ev.amountCents < owed) {
      console.error(`gift certificate ${c.code}: refused to activate (paid ${ev.amountCents} ${ev.currency ?? ""}, expected ${owed} ${c.currency})`);
      await tx.execute(sql`insert into domain_events (organization_id, type, entity_type, entity_id, payload) values (${orgId}, 'gift_certificate.payment_mismatch', 'gift_certificate', ${c.id}, ${JSON.stringify({ code: c.code, expectedCents: owed, paidCents: ev.amountCents, currency: ev.currency ?? null, wrongSession })}::jsonb)`);
      return null;
    }
    const [o] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, orgId));
    const date = localParts(ev.at, o.tz).date;
    const [updated] = await tx
      .update(giftCertificates)
      .set({ status: "active", paidAt: ev.at, issuedOn: date, paymentRef: ev.paymentRef, checkoutRef: ev.checkoutRef ?? c.checkoutRef })
      .where(eq(giftCertificates.id, c.id))
      .returning();
    const value = c.valueCents ?? 0;
    await post(tx, orgId, {
      date,
      memo: `Gift certificate ${c.code} sold online`,
      sourceType: "gift_certificate",
      sourceId: c.id,
      sourceEvent: "sold",
      lines: [
        { account: "stripe", debit: value + c.shippingCents },
        { account: "gift_certificates", credit: value },
        { account: "revenue", credit: c.shippingCents },
      ],
    });
    await tx.execute(sql`insert into domain_events (organization_id, type, entity_type, entity_id, payload) values (${orgId}, 'gift_certificate.sold', 'gift_certificate', ${c.id}, ${JSON.stringify({ code: c.code, valueCents: value, shippingCents: c.shippingCents, delivery: c.delivery })}::jsonb)`);
    return updated;
  });
  if (!done) return orgId;
  await deliverPurchase(done).catch((e) => console.error("gift certificate email failed", e));
  return orgId;
}

/**
 * Stripe took money back from an online gift sale (a refund, or a dispute that pulled the funds).
 * The certificate loses that much usable value so a buyer can't keep what they got their money back for.
 * `key` names the refund or dispute; the same key can be reported again as it changes (a dispute won puts the value back).
 * Returns null when no gift certificate was paid with this payment, so the caller can carry on as for an invoice.
 */
export async function reverseGiftPurchase(ev: { paymentRef: string; account: string | null; key: string; amountCents: number; at: Date }): Promise<{ orgId: string } | null> {
  if (!ev.paymentRef) return null;
  const db = systemDb();
  const [found] = await db.select().from(giftCertificates).where(eq(giftCertificates.paymentRef, ev.paymentRef));
  if (!found) return null;
  if ((found.providerAccount ?? null) !== ev.account) return { orgId: found.organizationId };
  const orgId = found.organizationId;
  await withSystemTenant({ organizationId: orgId }, async (tx) => {
    const [lock] = await tx.execute<{ id: string }>(sql`select id from gift_certificates where id = ${found.id} and organization_id = ${orgId} for update`);
    if (!lock) return;
    const [c] = await tx.select().from(giftCertificates).where(eq(giftCertificates.id, found.id));
    if (c.status === "pending_payment" || c.status === "draft") return;
    const entries = { ...(c.reversals ?? {}) };
    const before = entries[ev.key] ?? { amount: 0, taken: 0 };
    if (before.amount === ev.amountCents) return;
    const sumBefore = Object.values(entries).reduce((n, e) => n + e.amount, 0);
    const sumAfter = sumBefore - before.amount + ev.amountCents;
    const takenBefore = Object.values(entries).reduce((n, e) => n + e.taken, 0);
    // The first dollars handed back are the shipping; only what's beyond that comes off the certificate.
    const originalValue = (c.valueCents ?? 0) + takenBefore;
    const target = Math.min(originalValue - c.usedCents, Math.min(originalValue, Math.max(0, sumAfter - c.shippingCents)));
    const delta = Math.max(0, target) - takenBefore;
    entries[ev.key] = { amount: ev.amountCents, taken: before.taken + delta };
    const newValue = (c.valueCents ?? 0) - delta;
    const left = newValue - c.usedCents;
    let status = c.status;
    if (left <= 0) status = c.usedCents > 0 ? "used" : "void";
    else if (delta < 0 && (c.status === "void" || c.status === "used")) status = "active";
    await tx.update(giftCertificates).set({ reversals: entries, valueCents: newValue, status }).where(eq(giftCertificates.id, c.id));

    const change = ev.amountCents - before.amount; // money out of (or back into) the Stripe balance
    const [o] = await tx.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, orgId));
    const signed = (account: string, debit: number) => (debit >= 0 ? { account, debit } : { account, credit: -debit });
    await post(tx, orgId, {
      date: localParts(ev.at, o.tz).date,
      memo: `Gift certificate ${c.code}: ${ev.key.startsWith("dp:") ? "dispute" : "refund"} taken back from the sale`,
      sourceType: "gift_certificate",
      sourceId: c.id,
      sourceEvent: `reversal:${ev.key}:${before.amount}>${ev.amountCents}`,
      lines: [signed("stripe", -change), signed("gift_certificates", delta), signed("revenue", change - delta)],
    });
    await tx.execute(sql`insert into domain_events (organization_id, type, entity_type, entity_id, payload) values (${orgId}, 'gift_certificate.reversed', 'gift_certificate', ${c.id}, ${JSON.stringify({ code: c.code, key: ev.key, amountCents: ev.amountCents, takenCents: delta, status })}::jsonb)`);
  });
  return { orgId };
}

/** The buyer's receipt (with the printable certificate attached), a copy for the person it's for, and a heads-up to staff. */
async function deliverPurchase(c: Cert) {
  const org = await loadOrg(c.organizationId);
  if (!org) return;
  const link = giftPublicUrl(c.token);
  const money = (n: number) => formatMoney(n, c.currency);
  const value = c.valueCents ?? 0;
  const total = value + c.shippingCents;
  const pdf = await renderCertificatePdf(org, c);
  const attachments = [{ filename: `${c.code}.pdf`, content: Buffer.from(pdf), contentType: "application/pdf" }];
  const when = c.paidAt ? new Intl.DateTimeFormat("en-CA", { dateStyle: "medium", timeZone: org.timezone }).format(c.paidAt) : "";
  const row = (label: string, v: string, bold = false) => `<tr><td style="padding:6px 0;${bold ? "font-weight:700;border-top:1px solid #e5e7eb;" : ""}">${escapeHtml(label)}</td><td style="padding:6px 0;text-align:right;${bold ? "font-weight:700;border-top:1px solid #e5e7eb;" : ""}">${escapeHtml(v)}</td></tr>`;
  const receipt = `<table width="100%" cellpadding="0" cellspacing="0" style="font-size:14px;margin:16px 0">${row(`Gift certificate ${c.code}`, money(value))}${c.shippingCents > 0 ? row("Mailed to your address", money(c.shippingCents)) : ""}${row("Total paid", money(total), true)}</table>`;
  const shipLine = c.delivery === "shipped" ? `<p>We'll mail a printed copy to the address you gave. Your digital copy works right away.</p>` : "";
  const buyerHtml = emailLayout({
    businessName: org.name,
    heading: "Thanks for your order",
    bodyHtml: `<p>Hi ${escapeHtml(c.purchaserName ?? "there")}, your ${escapeHtml(org.name)} gift certificate is ready. This is your receipt${when ? ` for ${escapeHtml(when)}` : ""}.</p>${receipt}<p>The certificate is attached as a PDF you can print, and you can open it any time with the button below. Its number is <strong>${escapeHtml(c.code)}</strong>.</p>${shipLine}`,
    action: { label: "Open or print your certificate", url: link },
    footer: "Keep this email as your receipt.",
  });
  const buyerText = [`Thanks for your order from ${org.name}.`, `Gift certificate ${c.code}: ${money(value)}`, c.shippingCents > 0 ? `Mailed to your address: ${money(c.shippingCents)}` : "", `Total paid: ${money(total)}`, "", `Open or print it: ${link}`].filter((x) => x !== "").join("\n");
  if (c.purchaserEmail) {
    await sendEmail({ organizationId: org.id, to: c.purchaserEmail, subject: `Your ${org.name} gift certificate and receipt`, html: buyerHtml, text: buyerText, category: "gift_certificate.receipt", entityType: "gift_certificate", entityId: c.id, replyTo: org.email ?? undefined, attachments });
  }
  if (c.recipientEmail && c.recipientEmail !== c.purchaserEmail) {
    const who = c.fromName || c.purchaserName || "Someone";
    await sendEmail({
      organizationId: org.id,
      to: c.recipientEmail,
      subject: `${who} sent you a ${org.name} gift certificate`,
      html: emailLayout({
        businessName: org.name,
        heading: `${who} sent you a gift`,
        bodyHtml: `<p>${c.message ? `“${escapeHtml(c.message)}”` : `${escapeHtml(who)} bought you a gift certificate for ${escapeHtml(org.name)}.`}</p><p>It's worth <strong>${escapeHtml(money(value))}</strong> and its number is <strong>${escapeHtml(c.code)}</strong>. Tell us the number when you book, or hand the printed copy to your technician.</p>`,
        action: { label: "Open your gift certificate", url: link },
      }),
      text: `${who} sent you a ${org.name} gift certificate worth ${money(value)}. Number: ${c.code}. Open it: ${link}`,
      category: "gift_certificate.gift",
      entityType: "gift_certificate",
      entityId: c.id,
      replyTo: org.email ?? undefined,
      attachments,
    });
  }
  const ship = c.shipTo;
  await notifyMembersWithPermission(org.id, "invoices.view", {
    type: "gift_certificate.sold",
    title: `Gift certificate sold: ${money(value)}${c.delivery === "shipped" ? " (to mail)" : ""}`,
    body: c.delivery === "shipped" && ship ? `${c.code} for ${c.purchaserName}. Mail to ${[ship.name, ship.line1, ship.line2, ship.city, ship.province, ship.postalCode].filter(Boolean).join(", ")}.` : `${c.code} bought by ${c.purchaserName}.`,
    link: `/gift-certificates/${c.id}`,
  });
}

/** The buyer's own page, found by the private token in their link. */
export async function getGiftByToken(token: string) {
  const [c] = await systemDb().select().from(giftCertificates).where(eq(giftCertificates.token, token));
  if (!c) return null;
  const org = await loadOrg(c.organizationId);
  return org ? { cert: c, org } : null;
}

export type { Org };
