import "server-only";
import { z } from "zod";
import { and, desc, eq, gte, isNotNull, sql } from "drizzle-orm";
import { formatInTz } from "@/lib/dates";
import { systemDb, withSystemTenant } from "@/server/db/client";
import { machineRevenue, organizations, vendingMachines, vendingSites } from "@/server/db/schema";
import { generateToken } from "@/server/auth/tokens";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { postRevenue } from "./operations";

/**
 * Live card sales from the readers on vending machines. Each sale is booked as card revenue on the machine the
 * reader belongs to, the moment the processor tells us about it. Stripe Terminal sales arrive through the Stripe
 * webhook; any other platform (Nayax, Cantaloupe, a Zapier or Make step…) can post to the business's feed URL.
 */

export type CardSale = {
  organizationId: string;
  /** "stripe_terminal" or "card_feed". */
  source: string;
  externalRef: string;
  readerId?: string | null;
  machineCode?: string | null;
  amountCents: number;
  feeCents?: number | null;
  at: Date;
};

export type CardSaleResult = "booked" | "duplicate" | "unknown_reader";

export async function recordCardSale(s: CardSale): Promise<CardSaleResult> {
  const db = systemDb();
  const [org] = await db.select({ tz: organizations.timezone }).from(organizations).where(eq(organizations.id, s.organizationId));
  if (!org) return "unknown_reader";
  const [m] = await db
    .select({ id: vendingMachines.id, siteId: vendingMachines.siteId, code: vendingMachines.code })
    .from(vendingMachines)
    .where(
      and(
        eq(vendingMachines.organizationId, s.organizationId),
        s.readerId ? eq(vendingMachines.readerId, s.readerId) : s.machineCode ? sql`upper(${vendingMachines.code}) = ${s.machineCode.toUpperCase()}` : sql`false`,
      ),
    )
    .limit(1);
  if (!m) return "unknown_reader";
  const day = formatInTz(s.at, org.tz, "yyyy-MM-dd");
  const fees = Math.min(s.feeCents ?? 0, s.amountCents);
  const rows = await withSystemTenant({ organizationId: s.organizationId }, async (tx) => {
    const ins = await tx
      .insert(machineRevenue)
      .values({
        organizationId: s.organizationId,
        machineId: m.id,
        siteId: m.siteId,
        channel: "card",
        periodStart: day,
        periodEnd: day,
        grossCents: s.amountCents,
        feesCents: fees,
        transactions: 1,
        source: s.source,
        externalRef: s.externalRef,
        createdAt: s.at,
      })
      .onConflictDoNothing()
      .returning({ id: machineRevenue.id });
    // Same books entry as sales typed in by hand: bank (less fees), card fees, vending sales.
    if (ins[0]) await postRevenue(tx, { organizationId: s.organizationId, userId: null }, { id: ins[0].id, date: day, channel: "card", gross: s.amountCents, fees, code: m.code });
    return ins;
  });
  return rows.length ? "booked" : "duplicate";
}

/** Stripe Terminal: which business owns the connected account the sale came in on. */
export async function orgForStripeAccount(account: string | null) {
  if (!account) return null;
  const [o] = await systemDb().select({ id: organizations.id }).from(organizations).where(eq(organizations.stripeAccountId, account));
  return o?.id ?? null;
}

/** Card-feed URL token → business. */
export async function orgForFeedToken(token: string) {
  if (!/^[A-Za-z0-9_-]{16,80}$/.test(token)) return null;
  const [o] = await systemDb()
    .select({ id: organizations.id })
    .from(organizations)
    .where(sql`${organizations.settings}->>'vendingFeedToken' = ${token}`);
  return o?.id ?? null;
}

export const feedPayload = z.object({
  /** Reader serial / device ID, as set on the machine. */
  reader: z.string().trim().max(120).optional(),
  /** Or the machine's code from its QR sticker, e.g. VM-0003. */
  machine: z.string().trim().max(40).optional(),
  /** Whole cents, e.g. 275 for $2.75. */
  amount_cents: z.coerce.number().int().min(1).max(10_000_00),
  fee_cents: z.coerce.number().int().min(0).max(10_000_00).optional(),
  /** The platform's transaction ID, so a retry never counts twice. */
  id: z.string().trim().min(1).max(120),
  /** When it happened (ISO 8601). Defaults to now. */
  at: z.string().datetime({ offset: true }).optional(),
});

/** Today's card sales, the latest few, and the readers linked to machines. */
export async function liveCardSales(actor: Actor) {
  return query(actor, "vending.view", async (tx) => {
    const [org] = await tx.select({ tz: organizations.timezone, settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const today = formatInTz(new Date(), org.tz, "yyyy-MM-dd");
    const live = and(eq(machineRevenue.organizationId, actor.organizationId), isNotNull(machineRevenue.externalRef));
    const [t] = await tx
      .select({ cents: sql<number>`coalesce(sum(${machineRevenue.grossCents}), 0)::int`, n: sql<number>`count(*)::int` })
      .from(machineRevenue)
      .where(and(live, eq(machineRevenue.periodEnd, today)));
    const recent = await tx
      .select({ id: machineRevenue.id, at: machineRevenue.createdAt, cents: machineRevenue.grossCents, source: machineRevenue.source, machineId: vendingMachines.id, machine: vendingMachines.name, code: vendingMachines.code, site: vendingSites.name })
      .from(machineRevenue)
      .innerJoin(vendingMachines, eq(vendingMachines.id, machineRevenue.machineId))
      .leftJoin(vendingSites, eq(vendingSites.id, machineRevenue.siteId))
      .where(and(live, gte(machineRevenue.periodEnd, new Date(Date.parse(today) - 6 * 86400_000).toISOString().slice(0, 10))))
      .orderBy(desc(machineRevenue.createdAt))
      .limit(8);
    const [linked] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(vendingMachines)
      .where(and(eq(vendingMachines.organizationId, actor.organizationId), isNotNull(vendingMachines.readerId)));
    return { todayCents: t.cents, todayCount: t.n, recent, linkedReaders: linked.n, feedToken: org.settings.vendingFeedToken ?? null, timezone: org.tz };
  });
}

/** Make (or replace) the secret feed URL token. Replacing it stops the old URL working. */
export const rotateFeedToken = defineCommand({
  name: "vending.rotateFeedToken",
  permission: "vending.manage",
  input: z.object({}),
  run: async ({ tx, actor }) => {
    const token = generateToken();
    await tx
      .update(organizations)
      .set({ settings: sql`${organizations.settings} || ${JSON.stringify({ vendingFeedToken: token })}::jsonb` })
      .where(eq(organizations.id, actor.organizationId));
    return { token };
  },
});
