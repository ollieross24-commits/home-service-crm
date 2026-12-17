import "server-only";
import { z } from "zod";
import { and, asc, desc, eq, ilike, inArray, isNull, or, sql } from "drizzle-orm";
import { addresses, customers, invoices, organizations, payments, referralCards, type OrgSettings } from "@/server/db/schema";
import { systemDb, type Tx } from "@/server/db/client";
import { appUrl } from "@/lib/app-url";
import { makeCode, normalizeCode, resolveGiftSettings } from "@/lib/gift-certificates";
import { cardCounts, houseProgress, resolveCardSettings, type ResolvedCardSettings } from "@/lib/referral-cards";
import { defineCommand, query } from "../_core/command";
import { invalid, notFound, precondition } from "../_core/errors";
import { post, reverse } from "../ledger";
import { localParts } from "../scheduling";
import { recomputeInvoice } from "../invoices";
import { newToken } from "../gift-certificates";
import { isSelfReferral } from "./index";

/**
 * Referral cards. A house is given a small set of cards worth the same amount each. A card is used once, on a bill:
 *  - by a NEW customer (never paid a bill before, not the house, not the same address, phone or email), or
 *  - by the house itself on a later bill, but only after enough of its other cards were used by distinct new customers.
 * The discount is taken off the bill like a payment, and the books record it as marketing cost, not as money received.
 * Nothing here ever sends a message.
 */

export const cardPublicUrl = (token: string) => `${appUrl()}/rc/${token}`;
const CODE_PREFIX = "RC";

export const cardSettingsFor = (settings: OrgSettings | null | undefined) => resolveCardSettings(settings?.referrals?.cards);

type Card = typeof referralCards.$inferSelect;

// ---------- Rules (shared by the preview and the real thing) ----------

const alnum = (s: string | null | undefined) => (s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
const addressKey = (a: { line1: string; postalCode: string | null; city: string | null }) => `${alnum(a.line1)}|${alnum(a.postalCode) || alnum(a.city)}`;

async function addressKeys(tx: Tx, organizationId: string, customerId: string) {
  const rows = await tx.select({ line1: addresses.line1, postalCode: addresses.postalCode, city: addresses.city }).from(addresses).where(and(eq(addresses.organizationId, organizationId), eq(addresses.customerId, customerId), isNull(addresses.deletedAt)));
  return new Set(rows.filter((r) => alnum(r.line1)).map(addressKey));
}

type Verdict = { as: "new" | "owner" | null; reason: string | null };

/** Whether this card may be used on this bill right now, and in which role. `set` is every card of the house. */
async function evaluate(tx: Tx, organizationId: string, card: Card, set: Card[], inv: typeof invoices.$inferSelect, cfg: ResolvedCardSettings): Promise<Verdict> {
  const no = (reason: string): Verdict => ({ as: null, reason });
  if (card.status === "void") return no("This card has been cancelled.");
  if (card.status === "used") return no("This card has already been used.");
  if (inv.status === "void") return no("This invoice is void.");
  if (inv.status === "draft") return no("Send the invoice first, then take the card off it.");
  if (inv.totalCents - inv.amountPaidCents <= 0) return no("This invoice is already paid.");
  const [owner] = await tx.select().from(customers).where(and(eq(customers.id, card.ownerCustomerId), eq(customers.organizationId, organizationId)));
  if (!owner || owner.deletedAt) return no("The house this card was given to is no longer a customer.");

  if (inv.customerId === card.ownerCustomerId) {
    const ownUsed = set.some((c) => c.status === "used" && c.usedAs === "owner");
    if (ownUsed) return no("This house has already used one of its own cards.");
    const { progress: p } = await houseCounts(tx, cfg, set);
    if (p.left > 0) return no(`Not yet. ${p.left === 1 ? "One more of this house's cards" : `${p.left} more of this house's cards`} must be used by new customers, and their bills paid in full, first (${p.used} of ${p.needed} so far${p.pending ? `, ${p.pending} used but not paid yet` : ""}).`);
    return { as: "owner", reason: null };
  }

  const [who] = await tx.select().from(customers).where(and(eq(customers.id, inv.customerId), eq(customers.organizationId, organizationId)));
  if (!who) return no("Customer not found.");
  if (isSelfReferral(owner, { phone: who.phone, email: who.email })) return no("This customer has the same phone or email as the house that gave the card. A card can't be used for your own household.");
  const [mine, theirs] = await Promise.all([addressKeys(tx, organizationId, owner.id), addressKeys(tx, organizationId, who.id)]);
  if ([...theirs].some((k) => mine.has(k))) return no("This is the same address as the house that gave the card.");
  const [usedBefore] = await tx.select({ id: referralCards.id }).from(referralCards).where(and(eq(referralCards.organizationId, organizationId), eq(referralCards.usedByCustomerId, who.id), eq(referralCards.status, "used"), eq(referralCards.usedAs, "new")));
  if (usedBefore) return no("This customer has already used a referral card.");
  const [paidBefore] = await tx
    .select({ id: invoices.id })
    .from(invoices)
    .where(and(eq(invoices.organizationId, organizationId), eq(invoices.customerId, who.id), sql`${invoices.id} <> ${inv.id}`, sql`${invoices.status} <> 'void'`, sql`${invoices.amountPaidCents} > 0`))
    .limit(1);
  if (paidBefore) return no("Referral cards are for new customers. This customer has paid a bill before.");
  return { as: "new", reason: null };
}

/** Which of these cards were used by a new customer whose bill is now paid in full. Only those count toward the house's own card. */
async function countedIds(db: Tx | ReturnType<typeof systemDb>, cards: Card[]): Promise<Set<string>> {
  const used = cards.filter((c) => c.status === "used" && c.usedAs === "new" && c.usedInvoiceId);
  if (!used.length) return new Set();
  const rows = await (db as Tx)
    .select({ id: invoices.id, status: invoices.status, totalCents: invoices.totalCents, amountPaidCents: invoices.amountPaidCents, amountRefundedCents: invoices.amountRefundedCents })
    .from(invoices)
    .where(inArray(invoices.id, used.map((c) => c.usedInvoiceId!)));
  const byId = new Map(rows.map((r) => [r.id, r]));
  return new Set(used.filter((c) => { const inv = byId.get(c.usedInvoiceId!); return inv ? cardCounts(inv, c.usedAmountCents ?? 0) : false; }).map((c) => c.id));
}

/** Counts for one house: cards that count, cards used but waiting on their bill, and whether the house has used its own. */
async function houseCounts(db: Tx | ReturnType<typeof systemDb>, cfg: { neededBeforeOwn: number }, set: Card[]) {
  const counted = await countedIds(db, set);
  const usedNew = set.filter((c) => c.status === "used" && c.usedAs === "new").length;
  const ownUsed = set.some((c) => c.status === "used" && c.usedAs === "owner");
  return { counted, progress: houseProgress(cfg, counted.size, ownUsed, usedNew - counted.size) };
}

async function loadSet(tx: Tx, organizationId: string, ownerCustomerId: string, lock: boolean) {
  const base = tx.select().from(referralCards).where(and(eq(referralCards.organizationId, organizationId), eq(referralCards.ownerCustomerId, ownerCustomerId))).orderBy(asc(referralCards.slot));
  return lock ? base.for("update") : base;
}

// ---------- Settings ----------

export const setReferralCardSettings = defineCommand({
  name: "referralCards.settings",
  permission: "settings.manage",
  input: z.object({
    enabled: z.boolean(),
    amount: z.coerce.number().min(1).max(10000).default(50),
    perHouse: z.coerce.number().int().min(2).max(10).default(3),
    neededBeforeOwn: z.coerce.number().int().min(1).max(9).default(2),
    autoIssue: z.boolean().default(true),
    extraTerms: z.string().trim().max(1000, "Keep the extra terms under 1,000 characters").default(""),
  }),
  run: async ({ tx, actor, emit }, v) => {
    if (v.neededBeforeOwn >= v.perHouse) throw invalid("The house's own card needs at least one card left over, so the number to be used by others must be less than the cards per house.", { neededBeforeOwn: ["Too many"] });
    const [cur] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const settings: OrgSettings = { ...(cur?.settings ?? {}) };
    settings.referrals = { enabled: settings.referrals?.enabled ?? false, ...(settings.referrals?.reward ? { reward: settings.referrals.reward } : {}), cards: { enabled: v.enabled, amountCents: Math.round(v.amount * 100), perHouse: v.perHouse, neededBeforeOwn: v.neededBeforeOwn, autoIssue: v.autoIssue, ...(v.extraTerms ? { extraTerms: v.extraTerms } : {}) } };
    await tx.update(organizations).set({ settings }).where(eq(organizations.id, actor.organizationId));
    await emit({ type: "referral_cards.settings_changed", entityType: "organization", entityId: actor.organizationId, payload: { enabled: v.enabled } });
    return {};
  },
});

// ---------- Issuing ----------

async function uniqueCardCode(tx: Tx) {
  for (let i = 0; i < 12; i++) {
    const code = makeCode(CODE_PREFIX);
    const [hit] = await tx.select({ id: referralCards.id }).from(referralCards).where(eq(referralCards.code, code));
    if (!hit) return code;
  }
  throw new Error("Couldn't make a unique card ID. Try again.");
}

/** Gives a house its set (the missing slots only, so running it twice does nothing). Returns how many cards were made. */
export async function issueCardsFor(tx: Tx, organizationId: string, customerId: string, createdBy: string | null): Promise<number> {
  const [org] = await tx.select({ settings: organizations.settings, currency: organizations.currency }).from(organizations).where(eq(organizations.id, organizationId));
  const cfg = cardSettingsFor(org?.settings);
  if (!cfg.enabled) return 0;
  const [c] = await tx.select({ id: customers.id }).from(customers).where(and(eq(customers.id, customerId), eq(customers.organizationId, organizationId), isNull(customers.deletedAt)));
  if (!c) return 0;
  const have = await tx.select({ slot: referralCards.slot }).from(referralCards).where(and(eq(referralCards.organizationId, organizationId), eq(referralCards.ownerCustomerId, customerId)));
  // A house that already has a set (even one that was merged in) is left alone.
  if (have.length) return 0;
  let made = 0;
  for (let slot = 1; slot <= cfg.perHouse; slot++) {
    const rows = await tx
      .insert(referralCards)
      .values({ organizationId, ownerCustomerId: customerId, slot, code: await uniqueCardCode(tx), token: newToken(), amountCents: cfg.amountCents, currency: org.currency, createdBy })
      .onConflictDoNothing()
      .returning({ id: referralCards.id });
    made += rows.length;
  }
  return made;
}

export const issueReferralCards = defineCommand({
  name: "referralCards.issue",
  permission: "customers.edit",
  input: z.object({ customerId: z.uuid() }),
  run: async ({ tx, actor, emit }, v) => {
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    if (!cardSettingsFor(org?.settings).enabled) throw precondition("Turn referral cards on first (Customers, Referrals).");
    const made = await issueCardsFor(tx, actor.organizationId, v.customerId, actor.userId);
    if (made) await emit({ type: "referral_cards.issued", entityType: "customer", entityId: v.customerId, payload: { count: made } });
    return { made };
  },
});

/** Gives every customer who has paid a bill, and has no cards yet, their set. Safe to run again. */
export const issueReferralCardsToPaidCustomers = defineCommand({
  name: "referralCards.issueAll",
  permission: "customers.edit",
  input: z.object({}),
  run: async ({ tx, actor, emit }) => {
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    if (!cardSettingsFor(org?.settings).enabled) throw precondition("Turn referral cards on first (Customers, Referrals).");
    const rows = await tx.execute<{ id: string }>(sql`
      select c.id from customers c
      where c.organization_id = ${actor.organizationId} and c.deleted_at is null
        and exists (select 1 from invoices i where i.customer_id = c.id and i.status in ('paid', 'partially_paid') and i.amount_paid_cents > coalesce((select sum(r2.used_amount_cents) from referral_cards r2 where r2.used_invoice_id = i.id), 0))
        and not exists (select 1 from referral_cards r where r.owner_customer_id = c.id)
      order by c.created_at limit 500`);
    let houses = 0;
    for (const r of rows) if ((await issueCardsFor(tx, actor.organizationId, r.id, actor.userId)) > 0) houses++;
    if (houses) await emit({ type: "referral_cards.issued_bulk", entityType: "organization", entityId: actor.organizationId, payload: { houses } });
    return { houses };
  },
});

export const voidReferralCard = defineCommand({
  name: "referralCards.void",
  permission: "customers.edit",
  input: z.object({ id: z.uuid(), reason: z.string().trim().max(200).default("") }),
  run: async ({ tx, actor, emit }, v) => {
    const [lock] = await tx.execute<{ id: string }>(sql`select id from referral_cards where id = ${v.id} and organization_id = ${actor.organizationId} for update`);
    if (!lock) throw notFound("Referral card");
    const [c] = await tx.select().from(referralCards).where(eq(referralCards.id, v.id));
    if (c.status !== "active") throw precondition(c.status === "used" ? "A used card can't be cancelled. Undo its use on the invoice first." : "This card is already cancelled.");
    await tx.update(referralCards).set({ status: "void", voidedAt: new Date(), voidReason: v.reason }).where(eq(referralCards.id, c.id));
    await emit({ type: "referral_card.voided", entityType: "referral_card", entityId: c.id, payload: { code: c.code } });
    return {};
  },
});

/** Write down who a card was handed to. Tracking only. */
export const setCardGivenTo = defineCommand({
  name: "referralCards.givenTo",
  permission: "customers.edit",
  input: z.object({ id: z.uuid(), givenTo: z.string().trim().max(120) }),
  run: async ({ tx, actor }, v) => {
    const rows = await tx.update(referralCards).set({ givenTo: v.givenTo }).where(and(eq(referralCards.id, v.id), eq(referralCards.organizationId, actor.organizationId))).returning({ id: referralCards.id });
    if (!rows.length) throw notFound("Referral card");
    return {};
  },
});

export const markCardsPrinted = defineCommand({
  name: "referralCards.printed",
  permission: "customers.edit",
  input: z.object({ customerId: z.uuid() }),
  run: async ({ tx, actor }, v) => {
    await tx.update(referralCards).set({ printedAt: new Date() }).where(and(eq(referralCards.organizationId, actor.organizationId), eq(referralCards.ownerCustomerId, v.customerId), isNull(referralCards.printedAt)));
    return {};
  },
});

// ---------- Using a card ----------

export const redeemReferralCard = defineCommand({
  name: "referralCards.redeem",
  permission: "payments.collect",
  input: z.object({ code: z.string().trim().min(1, "Enter the card ID"), invoiceId: z.uuid() }),
  run: async ({ tx, actor, emit }, input) => {
    const code = normalizeCode(input.code);
    // Only a card from this business, and its whole set locked so two bills can't both be the one that unlocks the house.
    const [hit] = await tx.select({ id: referralCards.id, owner: referralCards.ownerCustomerId }).from(referralCards).where(and(eq(referralCards.code, code), eq(referralCards.organizationId, actor.organizationId)));
    if (!hit) throw invalid("That ID isn't one of yours. Check it and try again.", { code: ["Card not found"] });
    const set = await loadSet(tx, actor.organizationId, hit.owner, true);
    const card = set.find((c) => c.id === hit.id)!;
    const [invLock] = await tx.execute<{ id: string }>(sql`select id from invoices where id = ${input.invoiceId} and organization_id = ${actor.organizationId} for update`);
    if (!invLock) throw notFound("Invoice");
    const [inv] = await tx.select().from(invoices).where(eq(invoices.id, input.invoiceId));
    const [org] = await tx.select({ settings: organizations.settings, tz: organizations.timezone }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const verdict = await evaluate(tx, actor.organizationId, card, set, inv, cardSettingsFor(org.settings));
    if (!verdict.as) throw precondition(verdict.reason ?? "This card can't be used here.");
    const amount = Math.min(card.amountCents, inv.totalCents - inv.amountPaidCents);
    const [p] = await tx
      .insert(payments)
      .values({ organizationId: actor.organizationId, invoiceId: inv.id, customerId: inv.customerId, provider: "manual", method: "other", status: "succeeded", amountCents: amount, tipCents: 0, reference: `Referral card ${card.code}`, receivedAt: new Date(), recordedBy: actor.userId })
      .returning();
    await post(tx, actor.organizationId, {
      date: localParts(new Date(), org.tz).date,
      memo: `Referral card ${card.code} used on invoice #${inv.number}`,
      sourceType: "payment",
      sourceId: p.id,
      sourceEvent: "succeeded",
      createdBy: actor.userId,
      lines: [
        { account: "exp_marketing", debit: amount },
        { account: "ar", credit: amount },
      ],
    });
    await tx.update(referralCards).set({ status: "used", usedByCustomerId: inv.customerId, usedAs: verdict.as, usedInvoiceId: inv.id, usedPaymentId: p.id, usedAmountCents: amount, usedAt: new Date() }).where(eq(referralCards.id, card.id));
    await recomputeInvoice(tx, inv.id);
    await emit({ type: "payment.received", entityType: "payment", entityId: p.id, payload: { invoiceId: inv.id, customerId: inv.customerId, amountCents: amount, tipCents: 0, method: "referral_card" } });
    await emit({ type: "referral_card.used", entityType: "referral_card", entityId: card.id, payload: { code: card.code, as: verdict.as, invoiceId: inv.id, ownerCustomerId: card.ownerCustomerId, amountCents: amount } });
    return { code: card.code, as: verdict.as, amountCents: amount, currency: card.currency, invoiceNumber: inv.number };
  },
});

/** Takes a card's use back off a bill (it was put on the wrong one). The card goes back to active. */
export const undoReferralCardUse = defineCommand({
  name: "referralCards.undo",
  permission: "payments.refund",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor, emit }, v) => {
    const [first] = await tx.select({ owner: referralCards.ownerCustomerId }).from(referralCards).where(and(eq(referralCards.id, v.id), eq(referralCards.organizationId, actor.organizationId)));
    if (!first) throw notFound("Referral card");
    const set = await loadSet(tx, actor.organizationId, first.owner, true);
    const card = set.find((c) => c.id === v.id)!;
    if (card.status !== "used" || !card.usedPaymentId || !card.usedInvoiceId) throw precondition("This card hasn't been used.");
    const [org] = await tx.select({ settings: organizations.settings, tz: organizations.timezone }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const cfg = cardSettingsFor(org.settings);
    // The house's own use rests on the others being used, so that comes off first.
    if (card.usedAs === "new" && set.some((c) => c.status === "used" && c.usedAs === "owner")) {
      const counted = await countedIds(tx, set);
      if (counted.has(card.id) && counted.size - 1 < cfg.neededBeforeOwn) throw precondition("The house has already used one of its own cards. Undo that one first.");
    }
    await tx.execute(sql`select id from invoices where id = ${card.usedInvoiceId} for update`);
    const [p] = await tx.select().from(payments).where(eq(payments.id, card.usedPaymentId));
    if (p && p.status === "succeeded") {
      await tx.update(payments).set({ status: "canceled" }).where(eq(payments.id, p.id));
      await reverse(tx, actor.organizationId, { sourceType: "payment", sourceId: p.id, sourceEvent: "succeeded" }, { date: localParts(new Date(), org.tz).date, memo: `Referral card ${card.code} taken off the bill`, sourceEvent: "undone", createdBy: actor.userId });
    }
    await tx.update(referralCards).set({ status: "active", usedByCustomerId: null, usedAs: null, usedInvoiceId: null, usedPaymentId: null, usedAmountCents: null, usedAt: null }).where(eq(referralCards.id, card.id));
    await recomputeInvoice(tx, card.usedInvoiceId);
    await emit({ type: "referral_card.use_undone", entityType: "referral_card", entityId: card.id, payload: { code: card.code } });
    return {};
  },
});

// ---------- Reading ----------

/** What would happen if this card were used on this invoice. Changes nothing. */
export const previewReferralCode = (actor: Parameters<typeof query>[0], input: { code: string; invoiceId: string }) =>
  query(actor, ["invoices.view", "payments.collect"], async (tx) => {
    const code = normalizeCode(input.code);
    const [inv] = await tx.select().from(invoices).where(and(eq(invoices.id, input.invoiceId), eq(invoices.organizationId, actor.organizationId)));
    if (!inv) throw notFound("Invoice");
    const [card] = await tx.select().from(referralCards).where(and(eq(referralCards.code, code), eq(referralCards.organizationId, actor.organizationId)));
    if (!card) return { found: false as const, code };
    const set = await loadSet(tx, actor.organizationId, card.ownerCustomerId, false);
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const [owner] = await tx.select({ name: customers.displayName }).from(customers).where(eq(customers.id, card.ownerCustomerId));
    const v = await evaluate(tx, actor.organizationId, card, set, inv, cardSettingsFor(org.settings));
    const balance = inv.totalCents - inv.amountPaidCents;
    return { found: true as const, code: card.code, currency: card.currency, amountCents: card.amountCents, ownerName: owner?.name ?? "", as: v.as, reason: v.reason, applyCents: v.as ? Math.min(card.amountCents, Math.max(balance, 0)) : 0 };
  });

/** One house's cards, with who used each and where. For the customer page. */
export async function cardsForCustomer(tx: Tx, organizationId: string, customerId: string) {
  const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, organizationId));
  const cfg = cardSettingsFor(org?.settings);
  const rows = await tx
    .select({
      card: referralCards,
      usedByName: sql<string | null>`(select u.display_name from customers u where u.id = ${referralCards.usedByCustomerId})`,
      invoiceNumber: sql<number | null>`(select i.number from invoices i where i.id = ${referralCards.usedInvoiceId})`,
    })
    .from(referralCards)
    .where(and(eq(referralCards.organizationId, organizationId), eq(referralCards.ownerCustomerId, customerId)))
    .orderBy(asc(referralCards.slot));
  const { counted, progress } = await houseCounts(tx, cfg, rows.map((r) => r.card));
  return { enabled: cfg.enabled, cfg, rows: rows.map((r) => ({ ...r.card, usedByName: r.usedByName, invoiceNumber: r.invoiceNumber, counted: counted.has(r.card.id) })), progress };
}

export const customerReferralCards = (actor: Parameters<typeof query>[0], customerId: string) => query(actor, "customers.view", (tx) => cardsForCustomer(tx, actor.organizationId, customerId));

/** The business-wide list: every card with its holder and use. */
export const listReferralCards = (actor: Parameters<typeof query>[0], f: { q?: string; status?: string; page?: number } = {}) =>
  query(actor, "customers.view", async (tx) => {
    const per = 40;
    const page = Math.max(1, f.page ?? 1);
    const conds = [eq(referralCards.organizationId, actor.organizationId)];
    if (f.status && ["active", "used", "void"].includes(f.status)) conds.push(eq(referralCards.status, f.status));
    if (f.q?.trim()) {
      const like = `%${f.q.trim().replace(/[%_]/g, "")}%`;
      conds.push(or(ilike(referralCards.code, like), ilike(referralCards.givenTo, like), sql`exists (select 1 from customers c where c.id = ${referralCards.ownerCustomerId} and c.display_name ilike ${like})`)!);
    }
    const rows = await tx
      .select({
        card: referralCards,
        ownerName: sql<string>`(select c.display_name from customers c where c.id = ${referralCards.ownerCustomerId})`,
        usedByName: sql<string | null>`(select u.display_name from customers u where u.id = ${referralCards.usedByCustomerId})`,
        invoiceNumber: sql<number | null>`(select i.number from invoices i where i.id = ${referralCards.usedInvoiceId})`,
      })
      .from(referralCards)
      .where(and(...conds))
      .orderBy(desc(referralCards.createdAt), asc(referralCards.slot))
      .limit(per)
      .offset((page - 1) * per);
    const [{ total }] = await tx.select({ total: sql<number>`count(*)::int` }).from(referralCards).where(and(...conds));
    const [s] = await tx
      .select({
        cards: sql<number>`count(*)::int`,
        used: sql<number>`count(*) filter (where status = 'used')::int`,
        houses: sql<number>`count(distinct owner_customer_id)::int`,
        givenCents: sql<number>`coalesce(sum(used_amount_cents) filter (where status = 'used'), 0)::bigint`,
        newCustomers: sql<number>`count(*) filter (where status = 'used' and used_as = 'new')::int`,
      })
      .from(referralCards)
      .where(eq(referralCards.organizationId, actor.organizationId));
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const counted = await countedIds(tx, rows.map((r) => r.card));
    return { rows: rows.map((r) => ({ ...r, counted: counted.has(r.card.id) })), total, page, per, stats: { ...s, givenCents: Number(s.givenCents) }, cfg: cardSettingsFor(org?.settings) };
  });

// ---------- Customer-facing (no staff session) ----------

/** The digital copy of one card, by its private link. */
export async function getCardByToken(token: string) {
  const db = systemDb();
  const [card] = await db.select().from(referralCards).where(eq(referralCards.token, token));
  if (!card) return null;
  const [org] = await db.select().from(organizations).where(eq(organizations.id, card.organizationId));
  if (!org || org.deletedAt) return null;
  const [owner] = await db.select({ name: customers.displayName, referralCode: customers.referralCode }).from(customers).where(eq(customers.id, card.ownerCustomerId));
  return { card, org, ownerName: owner?.name ?? "", cfg: cardSettingsFor(org.settings) };
}

/** What a customer sees in their portal: their cards and how close their own is to unlocking. Names of other people are never shown. */
export async function cardsForPortal(customerId: string) {
  const db = systemDb();
  const [c] = await db.select({ organizationId: customers.organizationId }).from(customers).where(and(eq(customers.id, customerId), isNull(customers.deletedAt)));
  if (!c) return null;
  const [org] = await db.select({ settings: organizations.settings, name: organizations.name }).from(organizations).where(eq(organizations.id, c.organizationId));
  const cfg = cardSettingsFor(org?.settings);
  if (!cfg.enabled) return null;
  const rows = await db.select().from(referralCards).where(and(eq(referralCards.organizationId, c.organizationId), eq(referralCards.ownerCustomerId, customerId), inArray(referralCards.status, ["active", "used"]))).orderBy(asc(referralCards.slot));
  if (!rows.length) return null;
  const { counted, progress } = await houseCounts(db, cfg, rows);
  return { cfg, color: resolveGiftSettings(org.settings?.giftCertificates, org.name).color, cards: rows.map((r) => ({ id: r.id, code: r.code, token: r.token, amountCents: r.amountCents, currency: r.currency, status: r.status as "active" | "used", usedAs: r.usedAs, usedAt: r.usedAt, counted: counted.has(r.id) })), progress };
}

/** Whether this business has referral cards switched on. For showing or hiding buttons. */
export async function referralCardsOn(organizationId: string) {
  const [org] = await systemDb().select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, organizationId));
  return cardSettingsFor(org?.settings).enabled;
}
