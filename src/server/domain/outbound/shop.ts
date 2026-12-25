import "server-only";
import { randomBytes } from "node:crypto";
import { z } from "zod";
import { and, asc, desc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { courses, organizations, outboundBookingTypes, outboundCoupons, outboundOrders, outboundProducts, outboundShops } from "@/server/db/schema";
import { systemDb, type Tx } from "@/server/db/client";
import { DEFAULT_STYLE, styleInput } from "@/lib/landing-pages";
import { MAX_PAYMENTS, MAX_PRICE, MIN_CHARGE, cleanCode, productProblem, type Every } from "@/lib/shop";
import { MAX_CHOICES, MAX_OPTIONS, MAX_VALUES, MAX_WORD, itemKey, leftInAll, optionsProblem, shownOptions, type Choice } from "@/lib/shop-options";
import { TAX_RATE_BPS } from "@/lib/tax";
import { slugify } from "@/lib/utils";
import { countingEverybody, defineCommand } from "../_core/command";
import type { Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { moneyInput } from "../_core/schemas";
import { emailStatus } from "@/server/integrations/email";
import { cardAccountFor } from "../payments";
import { cleanTag } from "./contacts";
import { agencyQuery, assertAgency, isLiveAgency, liveAgency } from "./gate";
import { assertPictures } from "./pictures";

/**
 * What the agency sells online: the shop, its products and coupons, and what a visitor may see of them. Buying is in
 * orders.ts.
 */
const L = outboundShops;
const P = outboundProducts;
const C = outboundCoupons;
const O = outboundOrders;
export type Shop = typeof L.$inferSelect;
export type Product = typeof P.$inferSelect;
type Org = typeof organizations.$inferSelect;

const orNull = <T extends z.ZodType>(t: T) => z.union([z.literal("").transform(() => null), z.null(), t]);
const words = (max: number) => z.string().trim().max(max).transform((v) => v || null);

/** The business's shop, made the first time it's needed. */
export async function ownShop(tx: Tx, organizationId: string): Promise<Shop> {
  const mine = () => tx.select().from(L).where(eq(L.organizationId, organizationId));
  const [have] = await mine();
  if (have) return have;
  const [org] = await tx.select({ name: organizations.name, branding: organizations.branding }).from(organizations).where(eq(organizations.id, organizationId));
  const base = slugify(org.name) || "shop";
  // Asked across every business, because the address is shared by all of them.
  const [taken] = await systemDb().select({ id: L.id }).from(L).where(eq(L.slug, base));
  const accent = org.branding?.primaryColor;
  await tx
    .insert(L)
    .values({ organizationId, title: org.name.slice(0, 100), slug: taken || base.length < 3 ? `${base}-${randomBytes(3).toString("hex")}` : base, style: { ...DEFAULT_STYLE, ...(accent && /^#[0-9a-f]{6}$/i.test(accent) ? { accent } : {}) } })
    .onConflictDoNothing({ target: L.organizationId });
  return (await mine())[0];
}

function address(raw: string | undefined) {
  if (!raw?.trim()) return "";
  const slug = slugify(raw).slice(0, 60);
  if (slug.length < 3) throw invalid("Use at least 3 letters or numbers in the address", { slug: ["Use at least 3 letters or numbers"] });
  return slug;
}

export const saveShop = defineCommand({
  name: "outbound.saveShop",
  permission: "leads.edit",
  input: z.object({ title: z.string().trim().min(1, "Name your shop").max(100), slug: z.string().trim().max(80), intro: words(400), style: styleInput, shipping: moneyInput.refine((v) => v <= 100_000, "That's a lot for shipping"), terms: words(1500) }),
  run: async ({ tx, actor }, { slug: raw, shipping, ...v }) => {
    await assertAgency(tx, actor);
    const shop = await ownShop(tx, actor.organizationId);
    const slug = address(raw) || shop.slug;
    if ((await systemDb().select({ id: L.id }).from(L).where(and(eq(L.slug, slug), ne(L.id, shop.id)))).length) throw invalid("That address is taken. Try another one.", { slug: ["That address is taken"] });
    await tx.update(L).set({ ...v, slug, shippingCents: shipping }).where(eq(L.id, shop.id));
    return { slug };
  },
});

export const setShopLive = defineCommand({
  name: "outbound.setShopLive",
  permission: "leads.edit",
  input: z.object({ live: z.boolean() }),
  run: async ({ tx, actor }, { live }) => {
    await assertAgency(tx, actor);
    const shop = await ownShop(tx, actor.organizationId);
    if (live && !(await tx.select({ id: P.id }).from(P).where(and(eq(P.organizationId, actor.organizationId), eq(P.live, true), eq(P.listed, true))).limit(1)).length) throw precondition("Put a product on sale first.");
    await tx.update(L).set({ live }).where(eq(L.id, shop.id));
  },
});

// ---- Products ----

const RESERVED = ["cart"];
const price = moneyInput.refine((v) => v >= MIN_CHARGE, "The price has to be at least $0.50").refine((v) => v <= MAX_PRICE, "The price can be up to $50,000");
const stock = z.union([z.literal("").transform(() => null), z.null(), z.coerce.number().int("Enter a whole number").min(0, "Enter 0 or more").max(1_000_000)]);
const word = z.string().trim().min(1, "Fill in every option").max(MAX_WORD);
const productInput = z.object({
  id: z.uuid().optional(),
  name: z.string().trim().min(1, "Name it").max(120),
  slug: z.string().trim().max(80).optional(),
  summary: words(240),
  body: z.string().trim().max(8000),
  imageId: orNull(z.uuid()),
  imageAlt: words(200),
  price,
  every: z.union([z.literal("").transform(() => null), z.null(), z.enum(["month", "year"])]).default(null),
  payments: z.union([z.literal("").transform(() => null), z.null(), z.coerce.number().int("Enter a whole number").min(2, "Enter 2 or more, or leave it empty").max(MAX_PAYMENTS, `Enter ${MAX_PAYMENTS} or fewer`)]).default(null),
  taxable: z.boolean(),
  ships: z.boolean(),
  stock,
  /** What the stock was when they opened the page. Left alone since then, it stays what it is now, because some may have sold. */
  stockWas: stock.optional(),
  options: z.array(z.object({ name: word, values: z.array(word).min(1, "Fill in what people can pick").max(MAX_VALUES) })).max(MAX_OPTIONS).default([]),
  choices: z.array(z.object({ id: z.string().regex(/^[a-z0-9]{6,20}$/), values: z.array(word).max(MAX_OPTIONS), price, stock, was: stock.optional(), on: z.boolean() })).max(MAX_CHOICES).default([]),
  listed: z.boolean(),
  thanks: words(2000),
  link: orNull(z.string().trim().max(1000).regex(/^https:\/\/[^\s"'<>]+$/i, "Use a full address starting with https://")),
  linkLabel: words(60),
  courseId: orNull(z.uuid()),
  bookingId: orNull(z.uuid()),
  tag: z.string().transform((v) => cleanTag(v) || null),
  addonId: orNull(z.uuid()),
  addonText: words(200),
});
export type ProductInput = z.input<typeof productInput>;

async function productRow(tx: Tx, organizationId: string, id: string): Promise<Product> {
  const [p] = await tx.select().from(P).where(and(eq(P.id, id), eq(P.organizationId, organizationId))).for("update");
  if (!p) throw notFound("Product");
  return p;
}

/** The picture, course, booking page and add-on must be this business's own. */
async function assertRefs(tx: Tx, org: string, v: { imageId: string | null; courseId: string | null; bookingId: string | null; addonId: string | null; imageAlt?: string | null }) {
  await assertPictures(tx, org, [{ id: v.imageId, alt: v.imageAlt }]);
  if (v.courseId && !(await tx.select({ id: courses.id }).from(courses).where(and(eq(courses.id, v.courseId), eq(courses.organizationId, org)))).length) throw notFound("Course");
  if (v.bookingId && !(await tx.select({ id: outboundBookingTypes.id }).from(outboundBookingTypes).where(and(eq(outboundBookingTypes.id, v.bookingId), eq(outboundBookingTypes.organizationId, org), eq(outboundBookingTypes.priceCents, 0)))).length) throw invalid("Pick a booking page without a price. They've already paid here.", { bookingId: ["Pick a booking page without a price"] });
  if (v.addonId && !(await tx.select({ id: P.id }).from(P).where(and(eq(P.id, v.addonId), eq(P.organizationId, org)))).length) throw notFound("Product");
}

export const saveProduct = defineCommand({
  name: "outbound.saveProduct",
  permission: "leads.edit",
  input: productInput,
  run: async ({ tx, actor }, { id, slug: raw, price, stock, stockWas, choices, ...v }) => {
    await assertAgency(tx, actor);
    const org = actor.organizationId;
    await assertRefs(tx, org, v);
    if (v.every && v.ships) throw invalid("Something you send can't be paid every month or year. Untick one of the two.", { every: ["Something you send can't be paid every month or year"] });
    const odd = optionsProblem(v.options, choices.map((c) => ({ ...c, on: true })));
    if (odd) throw invalid(`${odd}.`, { options: [odd] });
    if (id && v.addonId === id) throw invalid("Pick a different product to offer with this one", { addonId: ["Pick a different product"] });
    // Also puts two saves at once in line, so they can't both take the same address.
    const shop = await ownShop(tx, org);
    await tx.select({ id: L.id }).from(L).where(eq(L.id, shop.id)).for("update");
    const old = id ? await productRow(tx, org, id) : null;
    const left = (typed: number | null, was: number | null | undefined, now: number | null | undefined) => (now !== undefined && was !== undefined && typed === was ? now : typed);
    const kinds: Choice[] = choices.map(({ price, was, ...c }) => ({ ...c, priceCents: price, stock: left(c.stock, was, old?.choices.find((x) => x.id === c.id)?.stock) }));
    const forSale = kinds.some((c) => c.on) ? kinds.filter((c) => c.on) : kinds;
    const set = {
      ...v, payments: v.every ? v.payments : null, choices: kinds,
      priceCents: kinds.length ? Math.min(...forSale.map((c) => c.priceCents)) : price,
      stock: kinds.length ? null : left(stock, stockWas, old?.choices.length ? undefined : old?.stock),
    };
    const kept = { stock: set.stock, choices: kinds.map((c) => ({ id: c.id, stock: c.stock })) };
    const taken = async (slug: string) => RESERVED.includes(slug) || (await tx.select({ id: P.id }).from(P).where(and(eq(P.organizationId, org), eq(P.slug, slug), id ? ne(P.id, id) : undefined))).length > 0;
    let slug = address(raw);
    if (slug && (await taken(slug))) throw invalid("Another product has that address", { slug: ["Another product has that address"] });
    if (id && old) {
      const problem = old.live ? productProblem(set) : null;
      if (problem) throw precondition(`${problem}. People can buy this, so it has to stay complete.`);
      slug ||= old.slug;
      await tx.update(P).set({ ...set, slug }).where(eq(P.id, id));
      return { id, slug, ...kept };
    }
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(P).where(eq(P.organizationId, org));
    if (n >= 300) throw precondition("You have 300 products. Delete one first.");
    if (!slug) {
      const base = slugify(v.name).slice(0, 44).replace(/-+$/, "");
      slug = base.length < 3 ? `item-${randomBytes(3).toString("hex")}` : base;
      for (let i = 2; await taken(slug); i++) slug = i > 50 ? `${base}-${randomBytes(3).toString("hex")}` : `${base}-${i}`;
    }
    const [r] = await tx.insert(P).values({ organizationId: org, ...set, slug, sortOrder: n, createdBy: actor.userId }).returning({ id: P.id, slug: P.slug });
    return { ...r, ...kept };
  },
});

export const setProductLive = defineCommand({
  name: "outbound.setProductLive",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), live: z.boolean() }),
  run: async ({ tx, actor }, { id, live }) => {
    await assertAgency(tx, actor);
    const p = await productRow(tx, actor.organizationId, id);
    const problem = live ? productProblem(p) : null;
    if (problem) throw precondition(`${problem}.`);
    await tx.update(P).set({ live }).where(eq(P.id, id));
  },
});

export const moveProduct = defineCommand({
  name: "outbound.moveProduct",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), by: z.union([z.literal(-1), z.literal(1)]) }),
  run: async ({ tx, actor }, { id, by }) => {
    await assertAgency(tx, actor);
    const rows = await tx.select({ id: P.id }).from(P).where(eq(P.organizationId, actor.organizationId)).orderBy(asc(P.sortOrder), asc(P.createdAt)).for("update");
    const i = rows.findIndex((r) => r.id === id);
    if (i < 0) throw notFound("Product");
    if (!rows[i + by]) return;
    [rows[i], rows[i + by]] = [rows[i + by], rows[i]];
    for (const [n, r] of rows.entries()) await tx.update(P).set({ sortOrder: n }).where(eq(P.id, r.id));
  },
});

/** Orders keep the name and price they had. What the buyer was given goes with the product, so that's only for ones nobody bought. */
export const deleteProduct = defineCommand({
  name: "outbound.deleteProduct",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    await productRow(tx, actor.organizationId, id);
    const [sold] = await tx.select({ id: O.id }).from(O).where(and(eq(O.organizationId, actor.organizationId), inArray(O.status, ["paid", "pending"]), sql`${O.lines} @> ${JSON.stringify([{ productId: id }])}::jsonb`)).limit(1);
    if (sold) throw precondition("Somebody bought this, and their order page still needs it. Take it off sale instead.");
    await tx.delete(P).where(eq(P.id, id));
  },
});

// ---- Coupons ----

const couponInput = z
  .object({
    id: z.uuid().optional(),
    code: z.string().transform(cleanCode).pipe(z.string().min(3, "Use at least 3 letters or numbers")),
    kind: z.enum(["percent", "amount"]),
    value: moneyInput,
    productId: orNull(z.uuid()),
    maxUses: z.union([z.literal("").transform(() => null), z.null(), z.coerce.number().int("Enter a whole number").min(1, "Enter 1 or more").max(1_000_000)]),
    endsOn: orNull(z.iso.date()),
  })
  .refine((v) => (v.kind === "percent" ? v.value >= 100 && v.value <= 10_000 && v.value % 100 === 0 : v.value >= 1 && v.value <= MAX_PRICE), { path: ["value"], message: "Enter a whole percent from 1 to 100, or an amount" });

export const saveCoupon = defineCommand({
  name: "outbound.saveCoupon",
  permission: "leads.edit",
  input: couponInput,
  run: async ({ tx, actor }, { id, kind, value, ...v }) => {
    await assertAgency(tx, actor);
    const org = actor.organizationId;
    if (v.productId) await productRow(tx, org, v.productId);
    const [other] = await tx.select({ id: C.id }).from(C).where(and(eq(C.organizationId, org), eq(C.code, v.code)));
    if (other && other.id !== id) throw invalid("You already have that code", { code: ["You already have that code"] });
    const set = { ...v, percent: kind === "percent" ? value / 100 : null, amountCents: kind === "amount" ? value : null };
    if (id) {
      const [r] = await tx.update(C).set(set).where(and(eq(C.id, id), eq(C.organizationId, org))).returning({ id: C.id });
      if (!r) throw notFound("Coupon");
      return r;
    }
    const [{ n }] = await tx.select({ n: sql<number>`count(*)::int` }).from(C).where(eq(C.organizationId, org));
    if (n >= 200) throw precondition("You have 200 coupons. Delete one first.");
    const [r] = await tx.insert(C).values({ organizationId: org, ...set }).returning({ id: C.id });
    return r;
  },
});

export const setCouponActive = defineCommand({
  name: "outbound.setCouponActive",
  permission: "leads.edit",
  input: z.object({ id: z.uuid(), active: z.boolean() }),
  run: async ({ tx, actor }, { id, active }) => {
    await assertAgency(tx, actor);
    if (!(await tx.update(C).set({ active }).where(and(eq(C.id, id), eq(C.organizationId, actor.organizationId))).returning({ id: C.id })).length) throw notFound("Coupon");
  },
});

export const deleteCoupon = defineCommand({
  name: "outbound.deleteCoupon",
  permission: "leads.edit",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, { id }) => {
    await assertAgency(tx, actor);
    if (!(await tx.delete(C).where(and(eq(C.id, id), eq(C.organizationId, actor.organizationId))).returning({ id: C.id })).length) throw notFound("Coupon");
  },
});

// ---- The agency's side ----

const sold = sql<number>`(select coalesce(sum((l->>'quantity')::int), 0)::int from outbound_orders o, jsonb_array_elements(o.lines) l where o.organization_id = "outbound_products"."organization_id" and o.status = 'paid' and not o.renewal and l->>'productId' = "outbound_products"."id"::text)`;
const used = sql<number>`(select count(*)::int from outbound_orders o where o.coupon_id = "outbound_coupons"."id" and o.status = 'paid')`;

export const shopHome = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const org = actor.organizationId;
    const shop = await ownShop(tx, org);
    const [o] = await tx.select().from(organizations).where(eq(organizations.id, org));
    const products = await countingEverybody(tx, actor, async () => tx.select({ id: P.id, name: P.name, slug: P.slug, priceCents: P.priceCents, every: P.every, payments: P.payments, live: P.live, listed: P.listed, stock: P.stock, choices: P.choices, imageId: P.imageId, sold }).from(P).where(eq(P.organizationId, org)).orderBy(asc(P.sortOrder), asc(P.createdAt)));
    const coupons = await tx.select({ id: C.id, code: C.code, percent: C.percent, amountCents: C.amountCents, productId: C.productId, maxUses: C.maxUses, endsOn: C.endsOn, active: C.active, used }).from(C).where(eq(C.organizationId, org)).orderBy(desc(C.active), desc(C.createdAt));
    return { shop, products, coupons, currency: o.currency, canCharge: cardAccountFor(o) !== null, chargesTax: o.settings.chargeTax !== false, canEmail: (await emailStatus(org)).connected };
  });

/** For menus: a landing page's buy section, a workflow, another product's add-on. */
export const listProducts = (actor: Actor) => agencyQuery(actor, "leads.view", (tx) => tx.select({ id: P.id, name: P.name, live: P.live, priceCents: P.priceCents }).from(P).where(eq(P.organizationId, actor.organizationId)).orderBy(asc(P.sortOrder), asc(P.createdAt)));

/** What the landing page editor draws a buy section with: the same facts visitors get. */
export const shopPreview = (actor: Actor) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const org = actor.organizationId;
    const [o] = await tx.select().from(organizations).where(eq(organizations.id, org));
    const rows = await tx.select().from(P).where(and(eq(P.organizationId, org), eq(P.live, true)));
    return { till: till(o, await ownShop(tx, org)), products: rows.map((p) => shown(o, p, new Map())) };
  });

export const productDetail = (actor: Actor, id: string) =>
  agencyQuery(actor, "leads.view", async (tx) => {
    const [product] = await tx.select().from(P).where(and(eq(P.id, id), eq(P.organizationId, actor.organizationId)));
    if (!product) throw notFound("Product");
    const [n] = await countingEverybody(tx, actor, async () => tx.select({ sold }).from(P).where(eq(P.id, id)));
    return { product, sold: n.sold };
  });

// ---- What visitors see ----

/** How many of each are taken by people who are paying right now, by `itemKey`: a small one doesn't take a large one away. */
export async function heldNow(tx: Tx, organizationId: string, now = new Date()): Promise<Map<string, number>> {
  const rows = await tx.select({ lines: O.lines }).from(O).where(and(eq(O.organizationId, organizationId), eq(O.status, "pending"), gt(O.expiresAt, now)));
  const out = new Map<string, number>();
  for (const r of rows) for (const l of r.lines) {
    const key = itemKey({ id: l.productId, choice: l.choice });
    out.set(key, (out.get(key) ?? 0) + l.quantity);
  }
  return out;
}
export const taxOn = (o: Pick<Org, "settings">, p: Pick<Product, "taxable">) => (p.taxable && o.settings.chargeTax !== false ? TAX_RATE_BPS : null);

/** What can still be ordered of something, with what's being paid for taken off. */
export const leftOf = (stock: number | null, taken: number | undefined) => (stock === null ? null : Math.max(0, stock - (taken ?? 0)));
const shown = (o: Org, p: Product, held: Map<string, number>) => {
  const choices = p.choices.filter((c) => c.on).map((c) => ({ id: c.id, values: c.values, priceCents: c.priceCents, left: leftOf(c.stock, held.get(itemKey({ id: p.id, choice: c.id }))) }));
  return {
    id: p.id, slug: p.slug, name: p.name, summary: p.summary, body: p.body, imageId: p.imageId, imageAlt: p.imageAlt ?? "", priceCents: p.priceCents, every: p.every as Every | null, payments: p.payments, taxBps: taxOn(o, p), ships: p.ships,
    options: shownOptions(p.options, choices), choices, left: p.options.length ? leftInAll(choices) : leftOf(p.stock, held.get(p.id)),
    addon: p.addonId ? { id: p.addonId, text: p.addonText } : null,
  };
};
export type ShownProduct = ReturnType<typeof shown>;

export const shopFace = (o: Org) => ({ id: o.id, name: o.name, phone: o.phone, timezone: o.timezone, logoUrl: o.logoData ? `/api/logo/${o.id}` : o.logoUrl });
/** What the order form needs besides the products. */
const till = (o: Org, s: Shop) => ({ shopId: s.id, currency: o.currency, shippingCents: s.shippingCents, terms: s.terms, open: cardAccountFor(o) !== null });
export type Till = ReturnType<typeof till>;

async function openShop(slug: string) {
  const db = systemDb() as unknown as Tx;
  const [s] = await db.select().from(L).where(eq(L.slug, slug));
  const org = s ? await liveAgency(db, s.organizationId) : null;
  return s && org ? { db, s, org } : null;
}
const front = (s: Shop) => ({ title: s.title, slug: s.slug, intro: s.intro, style: s.style, live: s.live });
export type ShopFront = ReturnType<typeof front>;

const listedFirst = [asc(P.sortOrder), asc(P.createdAt)];

export async function publicShop(slug: string) {
  const f = await openShop(slug);
  if (!f || !f.s.live) return null;
  const rows = await f.db.select().from(P).where(and(eq(P.organizationId, f.org.id), eq(P.live, true), eq(P.listed, true))).orderBy(...listedFirst);
  if (!rows.length) return null;
  const held = await heldNow(f.db, f.org.id);
  return { shop: front(f.s), org: shopFace(f.org), till: till(f.org, f.s), products: rows.map((p) => shown(f.org, p, held)) };
}

/** One product. Somebody with the link can buy it even when the shop is off or it isn't listed there. */
export async function publicProduct(slug: string, productSlug: string) {
  const f = await openShop(slug);
  if (!f) return null;
  const [p] = await f.db.select().from(P).where(and(eq(P.organizationId, f.org.id), eq(P.slug, productSlug), eq(P.live, true)));
  if (!p) return null;
  return { shop: front(f.s), org: shopFace(f.org), till: till(f.org, f.s), product: shown(f.org, p, await heldNow(f.db, f.org.id)), listed: p.listed && f.s.live };
}

/** The products somebody has in their cart, with whatever is offered next to them. Only what's for sale comes back. */
export async function cartProducts(slug: string, ids: string[]) {
  const f = await openShop(slug);
  if (!f) return null;
  return { shop: front(f.s), org: shopFace(f.org), till: till(f.org, f.s), products: await sellable(f.db, f.org, ids) };
}

async function sellable(db: Tx, org: Org, ids: string[]): Promise<ShownProduct[]> {
  const want = [...new Set(ids)].filter((x) => z.uuid().safeParse(x).success).slice(0, 40);
  if (!want.length) return [];
  const get = (xs: string[]) => db.select().from(P).where(and(eq(P.organizationId, org.id), eq(P.live, true), inArray(P.id, xs)));
  const rows = await get(want);
  const more = rows.flatMap((p) => (p.addonId && !want.includes(p.addonId) ? [p.addonId] : []));
  if (more.length) rows.push(...(await get(more)));
  const held = await heldNow(db, org.id);
  return rows.map((p) => shown(org, p, held));
}

/** For a landing page's buy sections: the products it sells and their add-ons. */
export async function productsForPage(org: Org, ids: string[]) {
  if (!ids.length || !isLiveAgency(org)) return null;
  const db = systemDb() as unknown as Tx;
  const [s] = await db.select().from(L).where(eq(L.organizationId, org.id));
  return s ? { till: till(org, s), products: await sellable(db, org, ids) } : null;
}
