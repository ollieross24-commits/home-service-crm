import "server-only";
import { SERVICE_CHOICES } from "@/lib/onboarding";
import { sniffType } from "@/server/integrations/storage";
import { z } from "zod";
import { and, asc, count, eq, gte, isNull, ne } from "drizzle-orm";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import { bookingBlocks, holidays, memberships, organizations, platformStaff, roles, taxRates, type BusinessHours, type OrgSettings } from "@/server/db/schema";
import { SYSTEM_ROLES, type SystemRoleKey } from "@/server/auth/permissions";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { conflict, forbidden, invalid, notFound, precondition } from "../_core/errors";
import { slugify } from "@/lib/utils";
import { INDUSTRY_KEYS, SERVICE_TRADES, type Industry } from "@/lib/industries";
import { publicSignupOpen } from "@/server/auth/auth";
import { statutoryHolidays } from "@/lib/holidays";
import { BA_KEYS } from "@/lib/before-after";
import { tradeWxRules, type WxRules, type WxSettings } from "@/lib/weather";
import { DEFAULT_MAX_PER_DAY, DEFAULT_WINDOW_MINUTES, MAX_PER_DAY_LIMIT, ONLINE_WINDOW_CHOICES } from "@/lib/booking-windows";
import { seedOrgDefaults, seedServiceIndicators, seedTrade, seedVendingServices, tradesFor } from "./seed";
import { ensureLedger } from "../ledger";
import { appUrl } from "@/lib/app-url";
import { payingBusinessOf, syncExtraBusinesses } from "../billing";
import { billingProvider, billingReady } from "@/server/integrations/billing";
import { webUrl } from "../_core/schemas";

export const DEFAULT_BUSINESS_HOURS: BusinessHours = {
  mon: { open: "08:00", close: "18:00" },
  tue: { open: "08:00", close: "18:00" },
  wed: { open: "08:00", close: "18:00" },
  thu: { open: "08:00", close: "18:00" },
  fri: { open: "08:00", close: "18:00" },
  sat: { open: "09:00", close: "15:00" },
  sun: null,
};

const PROVINCE_TAX: Record<string, { name: string; rateBps: number }[]> = {
  // Defaults offered at setup; businesses can change them.
  PE: [{ name: "HST", rateBps: 1500 }],
  NS: [{ name: "HST", rateBps: 1400 }],
  NB: [{ name: "HST", rateBps: 1500 }],
  NL: [{ name: "HST", rateBps: 1500 }],
  ON: [{ name: "HST", rateBps: 1300 }],
};

export async function seedSystemRoles(tx: Tx, organizationId: string) {
  const rows = await tx
    .insert(roles)
    .values(
      (Object.keys(SYSTEM_ROLES) as SystemRoleKey[]).map((key) => ({
        organizationId,
        key,
        name: SYSTEM_ROLES[key].name,
        description: SYSTEM_ROLES[key].description,
        isSystem: true,
        permissions: SYSTEM_ROLES[key].permissions,
      })),
    )
    .returning({ id: roles.id, key: roles.key });
  return Object.fromEntries(rows.map((r) => [r.key, r.id])) as Record<SystemRoleKey, string>;
}

export const setupOrganizationInput = z.object({
  name: z.string().trim().min(2, "Enter your business name").max(120),
  province: z.string().length(2),
  country: z.enum(["CA", "US"]).default("CA"),
  addressLine1: z.string().trim().max(200).optional(),
  addressLine2: z.string().trim().max(200).optional(),
  city: z.string().trim().max(80).optional(),
  postalCode: z.string().trim().max(12).optional(),
  timezone: z.string().min(3).default("America/Halifax"),
  phone: z.string().trim().max(40).optional().or(z.literal("")),
  email: z.email().optional().or(z.literal("")),
  /** Left out: worked out from the services picked, or exterior cleaning. */
  industries: z.array(z.enum(INDUSTRY_KEYS)).min(1, "Choose at least one").optional(),
  /** Answers to each trade's sign-up question. */
  trades: z.object({ lightingMode: z.enum(["seasonal", "permanent", "both"]).optional(), binArea: z.string().trim().max(120).optional(), detailingMode: z.enum(["mobile", "shop", "both"]).optional() }).optional(),
  goal: z.enum(["paid", "schedule", "quotes", "doors"]).optional(),
  teamSize: z.enum(["solo", "small", "medium", "large"]).optional(),
  /** Services picked at sign-up; empty means the usual four. */
  services: z.array(z.enum(SERVICE_CHOICES)).max(SERVICE_CHOICES.length).optional(),
});

/**
 * First-run setup. Creates the organization, system roles, owner membership, default tax rate and holidays.
 * Allowed only when the user has no membership yet and (for now) no organization exists.
 */
export const TRIAL_DAYS = Number(process.env.TRIAL_DAYS ?? 14);

/**
 * Creates a business with the user as its owner. `additional` is for someone who already runs a business and wants a
 * second, completely separate one (e.g. a vending business next to a cleaning business). Each business has its own
 * customers, money, team and settings.
 */
export async function setupOrganization(userId: string, raw: z.input<typeof setupOrganizationInput>, opts: { additional?: boolean; confirmCharge?: boolean; /** An account an agency opens for a client: it pays like any business, even though a Squall owner made it. */ client?: boolean; /** Runs in the same transaction, once the business is set up. */ after?: (tx: Tx, organizationId: string) => Promise<void> } = {}) {
  const parsed = setupOrganizationInput.parse(raw);
  const industries = tradesFor(parsed.industries ?? (parsed.services?.length ? [] : ["exterior_cleaning"]), parsed.services) as Industry[];
  const input = { ...parsed, industries };
  const db = systemDb();
  const [{ n }] = await db.select({ n: count() }).from(organizations);
  const owned = await db
    .select({ id: organizations.id, billingStatus: organizations.billingStatus, createdAt: organizations.createdAt })
    .from(memberships)
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
    .where(and(eq(memberships.userId, userId), eq(memberships.status, "active"), eq(roles.key, "owner")));
  if (opts.additional) {
    if (!owned.length) throw forbidden("Only business owners can add another business.");
  } else {
    if (n > 0 && !publicSignupOpen()) throw precondition("New businesses can't be created here. Ask an owner for an invitation.");
    const [{ m }] = await db.select({ m: count() }).from(memberships).where(eq(memberships.userId, userId));
    if (m > 0) throw conflict("You already belong to a business.");
  }
  // The platform owner's businesses aren't charged: the very first business on a fresh install, and any business a
  // Squall staff owner adds. (Comped and demo businesses are free too, but don't make their owners staff.)
  const [staff] = await db.select({ role: platformStaff.role }).from(platformStaff).where(eq(platformStaff.userId, userId));
  const exempt = !opts.client && (n === 0 || staff?.role === "owner");
  if (opts.client && staff?.role !== "owner") throw forbidden("Only a Squall owner can open client accounts.");
  // The outbound-agency business type is the platform owner's alone.
  if (input.industries.includes("agency") && staff?.role !== "owner") throw forbidden("That business type isn't available.");
  if (n === 0) await db.insert(platformStaff).values({ userId, role: "owner" }).onConflictDoNothing();
  // Anyone else's extra business is a secondary plan on the business that pays the main subscription.
  const payer = opts.additional && !exempt && !opts.client ? await payingBusinessOf(userId) : null;
  if (payer && (await billingReady()) && !opts.confirmCharge) throw precondition("Confirm the extra business charge to continue.");

  const orgId = crypto.randomUUID();
  await withSystemTenant({ organizationId: orgId, userId }, async (tx) => {
    let slug = slugify(input.name) || "business";
    const [{ s }] = await tx.select({ s: count() }).from(organizations).where(eq(organizations.slug, slug));
    if (s > 0) slug = `${slug}-${orgId.slice(0, 6)}`;
    await tx.insert(organizations).values({
      id: orgId,
      name: input.name,
      slug,
      province: input.province,
      country: input.country,
      currency: input.country === "US" ? "USD" : "CAD",
      addressLine1: input.addressLine1 || null,
      addressLine2: input.addressLine2 || null,
      city: input.city || null,
      postalCode: input.postalCode || null,
      timezone: input.timezone,
      phone: input.phone || null,
      email: input.email || null,
      industries: input.industries,
      // The first business on a fresh install is the platform owner's and never pays; everyone else starts a trial.
      billingStatus: exempt ? "exempt" : payer ? "addon" : "trialing",
      billingParentId: payer?.id ?? null,
      // A client's trial starts when their owner first signs in.
      trialEndsAt: exempt || payer || opts.client ? null : new Date(Date.now() + TRIAL_DAYS * 86400_000),
      businessHours: DEFAULT_BUSINESS_HOURS,
      settings: {
        bookingIntervalMinutes: 30,
        defaultTravelBufferMinutes: 15,
        invoiceDueDays: 14,
        estimateValidDays: 30,
        minBookingNoticeHours: 24,
        ...(input.goal || input.teamSize ? { onboarding: { goal: input.goal, teamSize: input.teamSize } } : {}),
        ...(input.trades && Object.values(input.trades).some(Boolean) ? { trades: input.trades } : {}),
      },
    });
    const roleIds = await seedSystemRoles(tx, orgId);
    await tx.insert(memberships).values({ organizationId: orgId, userId, roleId: roleIds.owner, status: "active", title: "Owner" });
    const taxes = PROVINCE_TAX[input.province] ?? [{ name: "GST", rateBps: 500 }];
    await tx.insert(taxRates).values(taxes.map((t, i) => ({ organizationId: orgId, name: t.name, rateBps: t.rateBps, isDefault: i === 0 })));
    const year = new Date().getFullYear();
    const hol = [...(statutoryHolidays(input.province, year) ?? []), ...(statutoryHolidays(input.province, year + 1) ?? [])];
    if (hol.length) {
      await tx.insert(holidays).values(hol.map((h) => ({ organizationId: orgId, date: h.date, name: h.name, closed: true }))).onConflictDoNothing();
    }
    await seedOrgDefaults(tx, orgId, input.industries, input.services);
    await (await import("../plans")).ensureRegionalTemplates(tx, orgId);
    await (await import("../staff-agreements")).ensureStaffTemplates(tx, orgId);
    await ensureLedger(tx, orgId);
    await opts.after?.(tx, orgId);
  });
  if (payer) await syncExtraBusinesses(payer.id);
  return { organizationId: orgId };
}

// ---------- Queries ----------

export async function getOrganization(actor: Actor) {
  return query(actor, null, async (tx) => {
    const [org] = await tx.select().from(organizations).where(eq(organizations.id, actor.organizationId));
    if (!org) throw notFound("Business");
    return org;
  });
}

export async function listTaxRates(actor: Actor) {
  return query(actor, null, (tx) =>
    tx.select().from(taxRates).where(eq(taxRates.organizationId, actor.organizationId)).orderBy(asc(taxRates.name)),
  );
}

export async function listHolidays(actor: Actor) {
  return query(actor, null, (tx) =>
    tx.select().from(holidays).where(eq(holidays.organizationId, actor.organizationId)).orderBy(asc(holidays.date)),
  );
}

/** Days and times the business has switched off for online booking, soonest first. Finished ones are left out. */
export async function listBookingBlocks(actor: Actor, today: string) {
  return query(actor, null, (tx) =>
    tx
      .select()
      .from(bookingBlocks)
      .where(and(eq(bookingBlocks.organizationId, actor.organizationId), gte(bookingBlocks.dateTo, today)))
      .orderBy(asc(bookingBlocks.dateFrom), asc(bookingBlocks.startMinute)),
  );
}

// ---------- Commands ----------

const optionalText = (max = 200) => z.string().trim().max(max).optional().transform((v) => (v ? v : null));

export const updateCompanyProfile = defineCommand({
  name: "organizations.updateProfile",
  permission: "settings.manage",
  input: z.object({
    name: z.string().trim().min(2).max(120),
    legalName: optionalText(),
    email: z.union([z.email(), z.literal("")]).optional().transform((v) => v || null),
    phone: optionalText(40),
    website: z.union([webUrl("Enter a full web address, like https://example.com"), z.literal("")]).optional().transform((v) => v || null),
    addressLine1: optionalText(),
    addressLine2: optionalText(),
    city: optionalText(80),
    province: z.string().length(2),
    country: z.enum(["CA", "US"]).default("CA"),
    postalCode: optionalText(12),
    timezone: z.string().min(3),
    taxNumber: optionalText(40),
    primaryColor: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional(),
  }),
  run: async ({ tx, actor, emit }, input) => {
    const { primaryColor, ...rest } = input;
    const [cur] = await tx.select({ branding: organizations.branding }).from(organizations).where(eq(organizations.id, actor.organizationId));
    await tx
      .update(organizations)
      .set({ ...rest, lat: null, lng: null, branding: { ...(cur?.branding ?? {}), ...(primaryColor ? { primaryColor } : {}) } })
      .where(eq(organizations.id, actor.organizationId));
    await emit({ type: "organization.updated", entityType: "organization", entityId: actor.organizationId });
  },
});

/** Saves an uploaded logo (a data: URL from the browser) or removes it when null. */
export const setLogo = defineCommand({
  name: "organizations.setLogo",
  permission: "settings.manage",
  input: z.object({ dataUrl: z.string().max(2_000_000).nullable() }),
  run: async ({ tx, actor }, input) => {
    if (!input.dataUrl) {
      await tx.update(organizations).set({ logoUrl: null, logoData: null, logoType: null }).where(eq(organizations.id, actor.organizationId));
      return { url: null };
    }
    const m = input.dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!m) throw invalid("Choose a PNG, JPG or WebP image.");
    const bytes = Uint8Array.from(Buffer.from(m[2], "base64"));
    const type = sniffType(bytes);
    if (!type || !["image/png", "image/jpeg", "image/webp"].includes(type)) throw invalid("That file isn't a PNG, JPG or WebP image.");
    if (bytes.byteLength > 1_000_000) throw invalid("That logo is too big. Try a smaller image.");
    const url = `${appUrl()}/api/logo/${actor.organizationId}?v=${Date.now().toString(36)}`;
    await tx.update(organizations).set({ logoUrl: url, logoData: m[2], logoType: type }).where(eq(organizations.id, actor.organizationId));
    return { url };
  },
});

const timeStr = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use HH:MM");
const dayHours = z
  .object({ open: timeStr, close: timeStr })
  .refine((d) => d.open < d.close, "Closing time must be after opening time")
  .nullable();

export const updateBusinessHours = defineCommand({
  name: "organizations.updateBusinessHours",
  permission: "settings.manage",
  input: z.object({ mon: dayHours, tue: dayHours, wed: dayHours, thu: dayHours, fri: dayHours, sat: dayHours, sun: dayHours }),
  run: async ({ tx, actor }, input) => {
    await tx.update(organizations).set({ businessHours: input }).where(eq(organizations.id, actor.organizationId));
  },
});

export const updateOperationalSettings = defineCommand({
  name: "organizations.updateOperationalSettings",
  permission: "settings.manage",
  input: z.object({
    bookingIntervalMinutes: z.coerce.number().int().refine((v) => [15, 30, 60].includes(v), "Choose 15, 30 or 60"),
    minJobPriceCents: z.coerce.number().int().min(0).max(10_000_000),
    minJobDurationMinutes: z.coerce.number().int().min(0).max(24 * 60),
    defaultTravelBufferMinutes: z.coerce.number().int().min(0).max(240),
    invoiceDueDays: z.coerce.number().int().min(0).max(120),
    estimateValidDays: z.coerce.number().int().min(1).max(365),
    minBookingNoticeHours: z.coerce.number().int().min(0).max(24 * 30),
    googleReviewUrl: z.union([webUrl(), z.literal("")]).optional(),
    confirmationTerms: z.string().max(10_000).optional(),
    paymentInstructions: z.string().max(2000).optional(),
  }),
  run: async ({ tx, actor }, input) => {
    const [cur] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    await tx
      .update(organizations)
      .set({ settings: { ...(cur?.settings ?? {}), ...input, googleReviewUrl: input.googleReviewUrl || undefined } })
      .where(eq(organizations.id, actor.organizationId));
  },
});

const limit = (unit: string, min: number, max: number) =>
  z
    .number({ error: "Enter a number, or leave it blank" })
    .min(min, `At least ${min} ${unit}`)
    .max(max, `At most ${max} ${unit}`)
    .nullable();

/**
 * Settings → Weather warnings: the rain, wind and cold that should warn the office off booking outside work, or turn
 * warnings off. Null means never warn about that. A value that matches the trade's default isn't saved, so it keeps
 * following the trade if the business adds or drops one.
 */
export const setWeatherRules = defineCommand({
  name: "organizations.setWeatherRules",
  permission: "settings.manage",
  input: z.object({
    on: z.boolean(),
    rainMm: limit("mm", 0.5, 100),
    windKmh: limit("km/h", 10, 150),
    coldC: limit("°C", -40, 20),
  }),
  run: async ({ tx, actor }, input) => {
    const [cur] = await tx
      .select({ settings: organizations.settings, industries: organizations.industries })
      .from(organizations)
      .where(eq(organizations.id, actor.organizationId));
    const base = tradeWxRules(cur?.industries);
    const own = <K extends keyof WxRules>(k: K) => (input[k] === (base?.[k] ?? null) ? undefined : input[k]);
    const weather: WxSettings = { off: input.on ? undefined : true, rainMm: own("rainMm"), windKmh: own("windKmh"), coldC: own("coldC") };
    await tx
      .update(organizations)
      .set({ settings: { ...(cur?.settings ?? {}), weather: JSON.parse(JSON.stringify(weather)) as WxSettings } })
      .where(eq(organizations.id, actor.organizationId));
  },
});

const hex = z.union([z.literal("").transform(() => null), z.string().regex(/^#[0-9a-fA-F]{6}$/, "Pick a colour")]).optional();
const opt = (n: number) => z.union([z.literal("").transform(() => null), z.string().trim().max(n)]).optional();

/** How invoices and estimates look: layout, colour, font, titles, columns, thank-you line, footer and default terms. */
export const setDocumentStyle = defineCommand({
  name: "organizations.setDocumentStyle",
  permission: "settings.manage",
  input: z.object({
    layout: z.enum(["classic", "modern", "bold", "minimal"]).default("classic"),
    accent: hex,
    font: z.enum(["sans", "serif"]).default("sans"),
    invoiceTitle: opt(40),
    estimateTitle: opt(40),
    showUnitPrice: z.boolean().default(true),
    showQuantity: z.boolean().default(true),
    showTaxNumber: z.boolean().default(true),
    beforeAfter: z.union([z.literal("").transform(() => null), z.enum(BA_KEYS)]).optional(),
    photosOnInvoices: z.boolean().default(false),
    thankYou: opt(200),
    footer: opt(1000),
    invoiceTerms: opt(10_000),
    estimateTerms: opt(10_000),
  }),
  run: async ({ tx, actor }, input) => {
    const [cur] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const documents = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, v ?? null])) as NonNullable<OrgSettings["documents"]>;
    await tx.update(organizations).set({ settings: { ...(cur?.settings ?? {}), documents } }).where(eq(organizations.id, actor.organizationId));
    return documents;
  },
});

export const upsertTaxRate = defineCommand({
  name: "organizations.upsertTaxRate",
  permission: "settings.manage",
  input: z.object({
    id: z.uuid().optional(),
    name: z.string().trim().min(1).max(40),
    ratePercent: z.coerce.number().min(0).max(100),
    isDefault: z.coerce.boolean().default(false),
    active: z.coerce.boolean().default(true),
  }),
  run: async ({ tx, actor }, input) => {
    const values = {
      organizationId: actor.organizationId,
      name: input.name,
      rateBps: Math.round(input.ratePercent * 100),
      isDefault: input.isDefault,
      active: input.active,
    };
    let id = input.id;
    if (id) {
      const res = await tx.update(taxRates).set(values).where(and(eq(taxRates.id, id), eq(taxRates.organizationId, actor.organizationId))).returning({ id: taxRates.id });
      if (!res.length) throw notFound("Tax rate");
    } else {
      [{ id }] = await tx.insert(taxRates).values(values).returning({ id: taxRates.id });
    }
    if (input.isDefault) {
      await tx.update(taxRates).set({ isDefault: false }).where(and(eq(taxRates.organizationId, actor.organizationId), ne(taxRates.id, id!)));
    }
    return { id: id! };
  },
});

const minuteOfDay = z
  .string()
  .regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Use a time like 13:00")
  .transform((v) => Number(v.slice(0, 2)) * 60 + Number(v.slice(3)));

/** How online booking looks to customers: how long an arrival window is and how many of them one day shows. */
export const setOnlineBooking = defineCommand({
  name: "organizations.setOnlineBooking",
  permission: "settings.manage",
  input: z.object({
    windowMinutes: z.coerce.number().int().refine((n) => (ONLINE_WINDOW_CHOICES as readonly number[]).includes(n), "Pick one of the window lengths"),
    maxPerDay: z.coerce.number().int().min(1, "Show at least 1 time a day").max(MAX_PER_DAY_LIMIT, `Show at most ${MAX_PER_DAY_LIMIT} times a day`),
  }),
  run: async ({ tx, actor }, input) => {
    const [cur] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const settings: OrgSettings = { ...(cur?.settings ?? {}) };
    // The defaults aren't stored, so they keep following any future change to them.
    if (input.windowMinutes === DEFAULT_WINDOW_MINUTES) delete settings.onlineWindowMinutes;
    else settings.onlineWindowMinutes = input.windowMinutes;
    if (input.maxPerDay === DEFAULT_MAX_PER_DAY) delete settings.onlineMaxPerDay;
    else settings.onlineMaxPerDay = input.maxPerDay;
    await tx.update(organizations).set({ settings }).where(eq(organizations.id, actor.organizationId));
  },
});

/** Switch off online booking for a day, a run of days, or part of each day. Jobs already booked are not touched. */
export const addBookingBlock = defineCommand({
  name: "organizations.addBookingBlock",
  permission: "settings.manage",
  input: z
    .object({
      dateFrom: z.iso.date(),
      dateTo: z.union([z.literal(""), z.iso.date()]).optional(),
      allDay: z.coerce.boolean().default(true),
      startTime: z.union([z.literal(""), minuteOfDay]).optional(),
      endTime: z.union([z.literal(""), minuteOfDay]).optional(),
      note: z.string().trim().max(120).optional().transform((v) => (v ? v : null)),
    })
    .superRefine((v, ctx) => {
      if (v.dateTo && v.dateTo < v.dateFrom) ctx.addIssue({ code: "custom", path: ["dateTo"], message: "The last day can't be before the first" });
      if (!v.allDay) {
        if (typeof v.startTime !== "number" || typeof v.endTime !== "number") ctx.addIssue({ code: "custom", path: ["startTime"], message: "Pick a start and an end time" });
        else if (v.endTime <= v.startTime) ctx.addIssue({ code: "custom", path: ["endTime"], message: "The end time must be after the start" });
      }
    }),
  run: async ({ tx, actor }, input) => {
    const partial = !input.allDay;
    const [row] = await tx
      .insert(bookingBlocks)
      .values({
        organizationId: actor.organizationId,
        dateFrom: input.dateFrom,
        dateTo: input.dateTo || input.dateFrom,
        startMinute: partial ? (input.startTime as number) : null,
        endMinute: partial ? (input.endTime as number) : null,
        note: input.note,
        createdBy: actor.userId,
      })
      .returning({ id: bookingBlocks.id });
    return row;
  },
});

export const removeBookingBlock = defineCommand({
  name: "organizations.removeBookingBlock",
  permission: "settings.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    await tx.delete(bookingBlocks).where(and(eq(bookingBlocks.id, input.id), eq(bookingBlocks.organizationId, actor.organizationId)));
  },
});

export const addHoliday = defineCommand({
  name: "organizations.addHoliday",
  permission: "settings.manage",
  input: z.object({
    date: z.iso.date(),
    name: z.string().trim().min(1).max(80),
    closed: z.coerce.boolean().default(true),
  }),
  run: async ({ tx, actor }, input) => {
    const [row] = await tx
      .insert(holidays)
      .values({ organizationId: actor.organizationId, ...input })
      .onConflictDoUpdate({ target: [holidays.organizationId, holidays.date], set: { name: input.name, closed: input.closed } })
      .returning({ id: holidays.id });
    return row;
  },
});

export const removeHoliday = defineCommand({
  name: "organizations.removeHoliday",
  permission: "settings.manage",
  input: z.object({ id: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    await tx.delete(holidays).where(and(eq(holidays.id, input.id), eq(holidays.organizationId, actor.organizationId)));
  },
});

export const addStatutoryHolidays = defineCommand({
  name: "organizations.addStatutoryHolidays",
  permission: "settings.manage",
  input: z.object({ year: z.coerce.number().int().min(2000).max(2100) }),
  run: async ({ tx, actor }, input) => {
    const [org] = await tx.select({ province: organizations.province }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const list = statutoryHolidays(org.province, input.year);
    if (!list) throw precondition(`Statutory holidays for ${org.province} aren't configured yet. Add them manually.`);
    await tx
      .insert(holidays)
      .values(list.map((h) => ({ organizationId: actor.organizationId, date: h.date, name: h.name, closed: true })))
      .onConflictDoNothing();
    return { added: list.length };
  },
});

export const updateIndustries = defineCommand({
  name: "organizations.updateIndustries",
  permission: "settings.manage",
  input: z.object({ industries: z.array(z.enum(INDUSTRY_KEYS)).min(1, "Choose at least one") }),
  run: async ({ tx, actor, emit }, parsed) => {
    // The outbound-agency type is the platform owner's: it can't be switched on here, and saving this form
    // (which doesn't list it) must not switch it off.
    const [cur] = await tx.select({ industries: organizations.industries }).from(organizations).where(eq(organizations.id, actor.organizationId));
    if (parsed.industries.includes("agency") && !cur?.industries.includes("agency")) throw forbidden("That business type isn't available.");
    const input = { industries: cur?.industries.includes("agency") && !parsed.industries.includes("agency") ? [...parsed.industries, "agency" as const] : parsed.industries };
    await tx.update(organizations).set({ industries: input.industries }).where(eq(organizations.id, actor.organizationId));
    // Switching a trade on seeds its price book once; switching it off only hides it (nothing is deleted).
    for (const t of SERVICE_TRADES) if (input.industries.includes(t)) await seedTrade(tx, actor.organizationId, t);
    if (input.industries.some((i) => (SERVICE_TRADES as readonly string[]).includes(i))) await seedServiceIndicators(tx, actor.organizationId);
    if (input.industries.includes("vending")) {
      await seedVendingServices(tx, actor.organizationId);
      // System roles were stored when the business was created; give them their default vending access now.
      const sys = await tx.select().from(roles).where(and(eq(roles.organizationId, actor.organizationId), eq(roles.isSystem, true)));
      for (const r of sys) {
        const defaults = SYSTEM_ROLES[r.key as SystemRoleKey]?.permissions.filter((p) => p.startsWith("vending.")) ?? [];
        const missing = defaults.filter((p) => !r.permissions.includes(p) && !r.permissions.includes("*"));
        if (missing.length) await tx.update(roles).set({ permissions: [...r.permissions, ...missing] }).where(eq(roles.id, r.id));
      }
    }
    await emit({ type: "organization.industries_changed", entityType: "organization", entityId: actor.organizationId, payload: { industries: input.industries } });
  },
});

/** The only tax setting: whether new estimates, invoices, jobs and plans add 15% tax by default. */
export const setChargeTax = defineCommand({
  name: "organizations.setChargeTax",
  permission: "settings.manage",
  input: z.object({ chargeTax: z.boolean() }),
  run: async ({ tx, actor }, input) => {
    const [o] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    await tx.update(organizations).set({ settings: { ...(o?.settings ?? {}), chargeTax: input.chargeTax } }).where(eq(organizations.id, actor.organizationId));
  },
});

/** Every business the user is an active member of, for the business switcher. */
export async function listMyBusinesses(userId: string) {
  return systemDb()
    .select({ id: organizations.id, name: organizations.name, industries: organizations.industries, roleName: roles.name, roleKey: roles.key })
    .from(memberships)
    .innerJoin(organizations, eq(organizations.id, memberships.organizationId))
    .innerJoin(roles, eq(roles.id, memberships.roleId))
    .where(and(eq(memberships.userId, userId), eq(memberships.status, "active"), isNull(organizations.deletedAt)))
    .orderBy(asc(memberships.createdAt));
}

/** The owner closes the first-week checklist on the dashboard. */
export const hideFirstWeek = defineCommand({
  name: "organizations.hideFirstWeek",
  permission: "settings.manage",
  input: z.object({}),
  run: async ({ tx, actor }) => {
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const settings = org?.settings ?? {};
    await tx.update(organizations).set({ settings: { ...settings, onboarding: { ...settings.onboarding, hidden: true } } }).where(eq(organizations.id, actor.organizationId));
  },
});

export const setRevenueGoal = defineCommand({
  name: "organizations.setRevenueGoal",
  permission: "settings.manage",
  input: z.object({ cents: z.coerce.number().int().min(0).max(100_000_000_00) }),
  run: async ({ tx, actor }, input) => {
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    await tx
      .update(organizations)
      .set({ settings: { ...(org?.settings ?? {}), monthlyRevenueGoalCents: input.cents || undefined } })
      .where(eq(organizations.id, actor.organizationId));
  },
});

const planChange = z.object({
  id: z.string().min(1).max(40),
  month: z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/, "Pick a month"),
  kind: z.enum(["tech", "rep", "truck", "price", "other"]),
  label: z.string().trim().min(1, "Describe it").max(80),
  effect: z.coerce.number().min(-0.9).max(3).default(0),
  qty: z.coerce.number().min(0).max(10_000_000).optional(),
});

const optNum = (min: number, max: number) => z.union([z.literal("").transform(() => null), z.null(), z.coerce.number().min(min).max(max)]).optional();

/** Saves the revenue goal and the numbers the goal planner works from. Blank numbers use the business's history. */
export const setGoalPlan = defineCommand({
  name: "organizations.setGoalPlan",
  permission: "settings.manage",
  input: z.object({
    goalCents: optNum(0, 10_000_000_000),
    kind: z.enum(["revenue", "arr"]).default("revenue"),
    period: z.enum(["month", "year"]).default("month"),
    winRate: optNum(0.01, 1),
    workDaysPerWeek: optNum(1, 7),
    jobsPerTechDay: optNum(0.5, 30),
    avgJobCents: optNum(100, 100_000_000),
    planWinRate: optNum(0, 1),
    planPriceCents: optNum(100, 10_000_000),
    mix: z
      .object({ quarterly: z.coerce.number().min(0).max(1), triannual: z.coerce.number().min(0).max(1), biannual: z.coerce.number().min(0).max(1), oneTime: z.coerce.number().min(0).max(1) })
      .refine((m) => m.quarterly + m.triannual + m.biannual + m.oneTime > 0, "Put at least one customer type in the mix")
      .nullable()
      .optional(),
    retention: optNum(0, 1),
    answers: z.record(z.string().max(40), z.string().max(40)).optional(),
  }),
  run: async ({ tx, actor }, input) => {
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const goalPlan = Object.fromEntries(Object.entries(input).map(([k, v]) => [k, v ?? null])) as NonNullable<OrgSettings["goalPlan"]>;
    // Saving the goal alone must not wipe the answers saved earlier.
    if (input.answers === undefined) goalPlan.answers = org?.settings.goalPlan?.answers;
    const settings: OrgSettings = { ...(org?.settings ?? {}), goalPlan };
    // A monthly revenue goal is also the dashboard's goal ring, so the two never disagree. An ARR goal isn't a month's revenue, so it leaves the ring alone.
    if (input.goalCents && input.kind === "revenue") settings.monthlyRevenueGoalCents = Math.round(input.period === "year" ? input.goalCents / Math.max(1, 12 - (org?.settings.forecastPlan?.closedMonths?.length ?? 0)) : input.goalCents);
    await tx.update(organizations).set({ settings }).where(eq(organizations.id, actor.organizationId));
    return goalPlan;
  },
});

/** Saves the answers to the bottleneck questions without touching the goal. */
export const setGrowthAnswers = defineCommand({
  name: "organizations.setGrowthAnswers",
  permission: "settings.manage",
  input: z.object({ answers: z.record(z.string().max(40), z.string().max(40)) }),
  run: async ({ tx, actor }, input) => {
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const settings: OrgSettings = { ...(org?.settings ?? {}), goalPlan: { ...(org?.settings.goalPlan ?? {}), answers: input.answers } };
    await tx.update(organizations).set({ settings }).where(eq(organizations.id, actor.organizationId));
    return input.answers;
  },
});

/** Saves the growth plan the 12-month forecast uses: months closed for weather and planned changes like hires. */
/** The business's Meta Pixel, so Facebook and Instagram ads learn which clicks became leads. */
export const setMetaPixel = defineCommand({
  name: "organizations.setMetaPixel",
  permission: "settings.manage",
  input: z.object({ pixelId: z.union([z.string().trim().regex(/^\d{6,20}$/, "A Pixel ID is the long number in Meta Events Manager"), z.literal("")]).default("") }),
  run: async ({ tx, actor }, input) => {
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const metaPixelId = input.pixelId || null;
    await tx.update(organizations).set({ settings: { ...(org?.settings ?? {}), metaPixelId } }).where(eq(organizations.id, actor.organizationId));
    return { metaPixelId };
  },
});

export const setForecastPlan = defineCommand({
  name: "organizations.setForecastPlan",
  permission: "settings.manage",
  input: z.object({ closedMonths: z.array(z.coerce.number().int().min(1).max(12)).max(11).default([]), changes: z.array(planChange).max(40).default([]) }),
  run: async ({ tx, actor }, input) => {
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId));
    const closedMonths = [...new Set(input.closedMonths)].sort((a, b) => a - b);
    const changes = [...input.changes].sort((a, b) => a.month.localeCompare(b.month));
    await tx
      .update(organizations)
      .set({ settings: { ...(org?.settings ?? {}), forecastPlan: { closedMonths, changes } } })
      .where(eq(organizations.id, actor.organizationId));
    return { closedMonths, changes };
  },
});

/** Adds one change to the plan and leaves the rest of it alone. */
export const addForecastChange = defineCommand({
  name: "organizations.addForecastChange",
  permission: "settings.manage",
  input: planChange.omit({ id: true }),
  run: async (ctx, input) => {
    const { tx, actor } = ctx;
    const [org] = await tx.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, actor.organizationId)).for("update");
    const plan = org?.settings.forecastPlan;
    return setForecastPlan.inTx(ctx, { closedMonths: plan?.closedMonths, changes: [...(plan?.changes ?? []), { ...input, id: crypto.randomUUID() }] });
  },
});

/**
 * Archives one of an owner's extra businesses: it disappears from the switcher and its secondary plan stops from the
 * next bill. Nothing is deleted. The business that pays the main subscription can't be archived while it has extras.
 */
export async function archiveBusiness(actor: Actor) {
  if (actor.roleKey !== "owner") throw forbidden("Only the owner can archive a business.");
  const db = systemDb();
  const mine = await listMyBusinesses(actor.userId!);
  if (mine.filter((b) => b.roleKey === "owner").length < 2) throw precondition("This is your only business. Cancel the subscription instead.");
  const [o] = await db.select().from(organizations).where(eq(organizations.id, actor.organizationId));
  if (!o) throw notFound("Business");
  const [{ extras }] = await db.select({ extras: count() }).from(organizations).where(and(eq(organizations.billingParentId, o.id), isNull(organizations.deletedAt)));
  if (extras > 0) throw precondition("This business pays for your other businesses. Archive those first.");
  await db.update(organizations).set({ deletedAt: new Date() }).where(eq(organizations.id, o.id));
  if (o.billingParentId) await syncExtraBusinesses(o.billingParentId);
  return { next: mine.find((b) => b.id !== o.id && b.roleKey === "owner")! };
}
