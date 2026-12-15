import "server-only";
import { q } from "@/server/db/qualified";
import { createHash } from "node:crypto";
import { z } from "zod";
import { addDays, format, parseISO } from "date-fns";
import { and, asc, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { systemDb, withSystemTenant, type Tx } from "@/server/db/client";
import {
  addresses,
  agreementTemplates,
  agreements,
  customers,
  invoices,
  jobStatusHistory,
  jobAssignments,
  jobs,
  organizations,
  servicePlanItems,
  servicePlanVisits,
  servicePlans,
  signatures,
} from "@/server/db/schema";
import { generateToken } from "@/server/auth/tokens";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { escapeHtml } from "@/lib/html";
import { formatMoney } from "@/lib/money";
import { AGREEMENT_OPTIONS, optionFields, resolveOptions, tidyTerms, upgradeAgreementBody } from "./agreement-options";
import { cleanVisitPrices, overrideFor, shapeVisit, termPricing, ADJUSTMENT_NAME, type PlanDiscount } from "@/lib/plan-pricing";
import {
  FREQUENCY_LABEL,
  termEnd,
  visitDates,
  visitsPerYear,
  type Frequency,
  type Unit,
} from "@/lib/plan-schedule";
import { scheduleEventProcessing } from "@/server/events/schedule";
import { defineCommand, query, type CommandContext } from "../_core/command";
import { systemActor, type Actor } from "../_core/actor";
import { invalid, notFound, precondition } from "../_core/errors";
import { nextNumber } from "../_core/sequences";
import { boolish, optText, uuidOrNull } from "../_core/schemas";
import { createJobInTx, lineItemInput, totalsFor } from "../jobs";
import { loadSchedulingRules, localParts } from "../scheduling";
import { issueInTx } from "../invoices";
import { notifyMembersWithPermission } from "../notifications";
import { appUrl } from "@/lib/app-url";
import { TZDate } from "@date-fns/tz";
import { COUNTRIES, isCountry, type CountryCode } from "@/lib/regions";
import {
  PLAN_AGREEMENT_KINDS,
  agreementKindFor,
  buildPlanAgreement,
  planAgreementName,
} from "./agreement-library";

export const DEFAULT_AGREEMENT = `# Maintenance Agreement

**{{business_name}}** ("we") and **{{customer_name}}** ("you") agree to the following service plan for the property at {{address}}.

## Services
{{services}}

## Schedule
{{frequency}}, starting {{start_date}}, for {{term_months}} months ({{visits}} visits). We'll contact you to confirm each visit. Weather may move a visit by a few days.

## Price
{{price_per_visit}} per visit plus tax, billed {{billing}}. Total for the term: {{contract_value}} plus tax.

## Renewal
{{renewal}}

## Cancellation
You can cancel future visits at any time by contacting us. Completed visits are billed at the plan price.

## Access & safety
Please give us access to the outside of the property on service days and keep pets indoors. Tell us about anything fragile or unusual near windows, gutters or siding.
`;

export function renderAgreement(body: string, f: Record<string, string>) {
  return body.replace(
    /\{\{\s*([a-z_]+)\s*\}\}/g,
    (_, k: string) => f[k] ?? `{{${k}}}`,
  );
}

export async function ensureDefaultTemplate(tx: Tx, organizationId: string) {
  const [t] = await tx
    .select()
    .from(agreementTemplates)
    .where(
      and(
        eq(agreementTemplates.organizationId, organizationId),
        eq(agreementTemplates.isDefault, true),
      ),
    );
  if (t) return t;
  const [created] = await tx
    .insert(agreementTemplates)
    .values({
      organizationId,
      name: "Standard maintenance agreement",
      body: DEFAULT_AGREEMENT,
      isDefault: true,
    })
    .returning();
  return created;
}

/**
 * Adds the ready-made window-cleaning plan agreements for the business's country, once. A flag on the business
 * records that it happened, so a template the owner deletes does not come back. Only window-cleaning businesses get them.
 */
export async function ensureRegionalTemplates(tx: Tx, organizationId: string) {
  const [org] = await tx
    .select({ country: organizations.country, industries: organizations.industries, settings: organizations.settings })
    .from(organizations)
    .where(eq(organizations.id, organizationId));
  if (!org || (org.settings.agreementsSeeded && (org.settings.agreementsVersion ?? 0) >= 2)) return;
  const country: CountryCode = isCountry(org.country) ? org.country : "CA";
  if (!org.settings.agreementsSeeded && org.industries.includes("exterior_cleaning")) {
    const [{ n }] = await tx
      .select({ n: sql<number>`count(*)::int` })
      .from(agreementTemplates)
      .where(and(eq(agreementTemplates.organizationId, organizationId), sql`${agreementTemplates.kind} like any (array['quarterly','triannual','biannual'])`));
    if (!n)
      await tx.insert(agreementTemplates).values(
        PLAN_AGREEMENT_KINDS.map((k) => ({
          organizationId,
          name: planAgreementName(k.kind, country),
          body: buildPlanAgreement(k.kind, country),
          kind: k.kind,
        })),
      );
  } else if (org.settings.agreementsSeeded) {
    // Templates seeded before the agreement switches existed: swap their old wording for the switchable fields.
    const old = await tx
      .select({ id: agreementTemplates.id, body: agreementTemplates.body })
      .from(agreementTemplates)
      .where(and(eq(agreementTemplates.organizationId, organizationId), sql`${agreementTemplates.kind} like any (array['quarterly','triannual','biannual'])`));
    for (const t of old) {
      const body = upgradeAgreementBody(t.body);
      if (body !== t.body) await tx.update(agreementTemplates).set({ body }).where(eq(agreementTemplates.id, t.id));
    }
  }
  await tx
    .update(organizations)
    .set({ settings: sql`${organizations.settings} || ${JSON.stringify({ agreementsSeeded: org.settings.agreementsSeeded ?? country, agreementsVersion: 2 })}::jsonb` })
    .where(eq(organizations.id, organizationId));
}

// ---------- Pricing ----------

/** The plan's standard discount, whichever way the owner entered it. */
export function planDiscountOf(p: { discountType: string; discountPercent: number; discountAmountCents: number }): PlanDiscount {
  if (p.discountType === "amount" && p.discountAmountCents > 0) return { type: "amount", cents: p.discountAmountCents };
  if (p.discountPercent > 0) return { type: "percent", percent: p.discountPercent };
  return { type: "none" };
}

function planPricing(
  items: z.output<typeof lineItemInput>[],
  discount: PlanDiscount,
  visits: number,
  visitPrices: Record<string, number>,
) {
  const t = termPricing(items, discount, visitPrices, visits);
  return {
    perVisitSubtotalCents: t.standard.priceCents,
    perVisitTaxCents: t.standard.taxCents,
    contractValueCents: t.contractCents,
    visitPrices: cleanVisitPrices(visitPrices, visits, t.standard.priceCents),
  };
}

/**
 * The job lines and discount for one visit of a plan: the plan's services and standard discount, unless the owner set
 * this visit's own price. Used for the booked jobs, so what the customer is billed is what the agreement showed.
 */
export function visitJob(
  items: { serviceId: string | null; name: string; description: string | null; quantity: number | string; unitPriceCents: number; taxRateBps: number | null; durationMinutes: number | null }[],
  plan: { discountType: string; discountPercent: number; discountAmountCents: number; visitPrices: Record<string, number> },
  visitNumber: number,
) {
  const lines = items.map((i) => ({ ...i, quantity: Number(i.quantity) }));
  const shape = shapeVisit(lines, planDiscountOf(plan), overrideFor(plan.visitPrices, visitNumber));
  return {
    shape,
    items: shape.lines.map((l) =>
      "adjustment" in l
        ? { serviceId: null, name: ADJUSTMENT_NAME, description: null, quantity: 1, unitPriceCents: l.unitPriceCents, taxRateBps: l.taxRateBps, durationMinutes: null, optional: false, selected: true }
        : { serviceId: l.serviceId, name: l.name, description: l.description, quantity: l.quantity, unitPriceCents: l.unitPriceCents, taxRateBps: l.taxRateBps, durationMinutes: l.durationMinutes, optional: false, selected: true },
    ),
    discount: shape.discount,
  };
}

// ---------- Create / update ----------

const planInput = z
  .object({
    customerId: z.uuid("Choose a customer"),
    addressId: uuidOrNull,
    name: z.string().trim().min(2, "Name the plan").max(120),
    frequency: z.enum([
      "monthly",
      "biweekly",
      "quarterly",
      "three_per_year",
      "twice_per_year",
      "annually",
      "custom",
    ]),
    customEvery: z.coerce.number().int().min(1).max(365).optional().nullable(),
    customUnit: z.enum(["days", "weeks", "months"]).optional().nullable(),
    startDate: z.iso.date("Choose a start date"),
    termMonths: z.coerce.number().int().min(1).max(60).default(12),
    items: z.array(lineItemInput).min(1, "Add at least one service").max(50),
    discountPercent: z.coerce.number().min(0).max(100).default(0),
    discountType: z.enum(["percent", "amount"]).default("percent"),
    /** Dollars off every visit, in cents, when discountType is "amount". */
    discountAmountCents: z.coerce.number().int().min(0).max(100_000_000).default(0),
    /** Pre-tax price in cents for single visits that differ from the standard one, keyed by visit number. */
    visitPrices: z.record(z.string(), z.coerce.number().int().min(0).max(100_000_000)).default({}),
    /** Agreement clauses switched on or off: {insured: true, tracks: false}. */
    agreementOptions: z.record(z.string(), z.boolean()).optional(),
    billing: z.enum(["per_visit", "upfront"]).default("per_visit"),
    autoRenew: boolish.default(true),
    renewalNoticeDays: z.coerce.number().int().min(0).max(180).default(30),
    visitDurationMinutes: z.coerce
      .number()
      .int()
      .min(15)
      .max(16 * 60)
      .optional()
      .nullable(),
    preferredCrewId: uuidOrNull,
    notes: optText(5000),
  })
  .refine((v) => v.frequency !== "custom" || (v.customEvery && v.customUnit), {
    message: "Set how often",
    path: ["customEvery"],
  });

async function writePlanItems(
  tx: Tx,
  orgId: string,
  planId: string,
  items: z.output<typeof lineItemInput>[],
) {
  await tx.delete(servicePlanItems).where(eq(servicePlanItems.planId, planId));
  await tx
    .insert(servicePlanItems)
    .values(
      items.map((i, idx) => ({
        organizationId: orgId,
        planId,
        serviceId: i.serviceId,
        name: i.name,
        description: i.description,
        quantity: i.quantity,
        unitPriceCents: i.unitPriceCents,
        taxRateBps: i.taxRateBps,
        durationMinutes: i.durationMinutes,
        sortOrder: idx,
      })),
    );
}

function derive(input: z.output<typeof planInput>) {
  const endDate = termEnd(input.startDate, input.termMonths);
  const dates = visitDates(
    input.startDate,
    endDate,
    input.frequency,
    input.customEvery,
    input.customUnit as Unit | null,
  );
  if (dates.length === 0)
    throw invalid("This schedule has no visits in the term.", {
      termMonths: ["Make the term longer"],
    });
  const standardDiscount = planDiscountOf({
    discountType: input.discountType,
    discountPercent: input.discountPercent,
    discountAmountCents: input.discountAmountCents,
  });
  const price = planPricing(input.items, standardDiscount, dates.length, input.visitPrices);
  const duration =
    input.visitDurationMinutes ??
    (input.items.reduce((s, i) => s + (i.durationMinutes ?? 0), 0) || 120);
  return { endDate, dates, price, duration };
}

export const createPlan = defineCommand({
  name: "plans.create",
  permission: "service_plans.create",
  input: planInput,
  run: async ({ tx, actor, emit }, input) => {
    const [c] = await tx
      .select({ id: customers.id })
      .from(customers)
      .where(
        and(
          eq(customers.id, input.customerId),
          eq(customers.organizationId, actor.organizationId),
          isNull(customers.deletedAt),
        ),
      );
    if (!c) throw notFound("Customer");
    let addressId = input.addressId;
    if (!addressId) {
      const [a] = await tx
        .select({ id: addresses.id })
        .from(addresses)
        .where(and(eq(addresses.customerId, c.id), isNull(addresses.deletedAt)))
        .orderBy(desc(addresses.isPrimary))
        .limit(1);
      addressId = a?.id ?? null;
    }
    const d = derive(input);
    const number = await nextNumber(tx, actor.organizationId, "plan");
    const [p] = await tx
      .insert(servicePlans)
      .values({
        organizationId: actor.organizationId,
        number,
        customerId: c.id,
        addressId,
        name: input.name,
        frequency: input.frequency,
        customEvery: input.frequency === "custom" ? input.customEvery : null,
        customUnit:
          input.frequency === "custom" ? (input.customUnit as Unit) : null,
        startDate: input.startDate,
        termMonths: input.termMonths,
        endDate: d.endDate,
        perVisitSubtotalCents: d.price.perVisitSubtotalCents,
        perVisitTaxCents: d.price.perVisitTaxCents,
        discountPercent: input.discountType === "percent" ? input.discountPercent : 0,
        discountType: input.discountType,
        discountAmountCents: input.discountType === "amount" ? input.discountAmountCents : 0,
        visitPrices: d.price.visitPrices,
        agreementOptions: input.agreementOptions ?? {},
        visitsPerTerm: d.dates.length,
        contractValueCents: d.price.contractValueCents,
        visitDurationMinutes: d.duration,
        billing: input.billing,
        autoRenew: input.autoRenew,
        renewalNoticeDays: input.renewalNoticeDays,
        preferredCrewId: input.preferredCrewId,
        notes: input.notes,
        publicToken: generateToken(24),
        salespersonId: actor.userId,
        createdBy: actor.userId,
      })
      .returning({ id: servicePlans.id, number: servicePlans.number });
    await writePlanItems(tx, actor.organizationId, p.id, input.items);
    await emit({
      type: "service_plan.created",
      entityType: "service_plan",
      entityId: p.id,
      payload: {
        customerId: c.id,
        contractValueCents: d.price.contractValueCents,
      },
    });
    return p;
  },
});

export const updatePlan = defineCommand({
  name: "plans.update",
  permission: "service_plans.edit",
  input: planInput.and(z.object({ id: z.uuid() })),
  run: async (ctx, input) => {
    const { tx, actor } = ctx;
    const [p] = await tx
      .select()
      .from(servicePlans)
      .where(
        and(
          eq(servicePlans.id, input.id),
          eq(servicePlans.organizationId, actor.organizationId),
          isNull(servicePlans.deletedAt),
        ),
      );
    if (!p) throw notFound("Plan");
    if (!["draft", "pending_signature"].includes(p.status))
      throw precondition(
        "Active plans can't be re-priced. Cancel it and create a new plan, or change it at renewal.",
      );
    const d = derive(input);
    await tx
      .update(servicePlans)
      .set({
        name: input.name,
        addressId: input.addressId ?? p.addressId,
        frequency: input.frequency,
        customEvery: input.frequency === "custom" ? input.customEvery : null,
        customUnit:
          input.frequency === "custom" ? (input.customUnit as Unit) : null,
        startDate: input.startDate,
        termMonths: input.termMonths,
        endDate: d.endDate,
        perVisitSubtotalCents: d.price.perVisitSubtotalCents,
        perVisitTaxCents: d.price.perVisitTaxCents,
        discountPercent: input.discountType === "percent" ? input.discountPercent : 0,
        discountType: input.discountType,
        discountAmountCents: input.discountType === "amount" ? input.discountAmountCents : 0,
        visitPrices: d.price.visitPrices,
        ...(input.agreementOptions ? { agreementOptions: input.agreementOptions } : {}),
        visitsPerTerm: d.dates.length,
        contractValueCents: d.price.contractValueCents,
        visitDurationMinutes: d.duration,
        billing: input.billing,
        autoRenew: input.autoRenew,
        renewalNoticeDays: input.renewalNoticeDays,
        preferredCrewId: input.preferredCrewId,
        notes: input.notes,
        status: "draft",
      })
      .where(eq(servicePlans.id, p.id));
    await writePlanItems(tx, actor.organizationId, p.id, input.items);
    // The booked visit days and prices came from the old terms: take them back; the next agreement books them again.
    await unbookPlanVisits(ctx, p.id, "Plan terms changed before signing");
    // any unsigned agreement no longer matches the terms
    await tx
      .update(agreements)
      .set({ status: "void" })
      .where(
        and(eq(agreements.planId, p.id), eq(agreements.status, "pending")),
      );
  },
});

/** Turns agreement clauses on or off (insured, tracks included, ...). The agreement is written again the next time it is sent. */
export const setPlanAgreementOptions = defineCommand({
  name: "plans.setAgreementOptions",
  permission: "service_plans.edit",
  input: z.object({ id: z.uuid(), options: z.record(z.string(), z.boolean()) }),
  run: async (ctx, input) => {
    const { tx, actor } = ctx;
    const [p] = await tx
      .select()
      .from(servicePlans)
      .where(and(eq(servicePlans.id, input.id), eq(servicePlans.organizationId, actor.organizationId), isNull(servicePlans.deletedAt)));
    if (!p) throw notFound("Plan");
    if (!["draft", "pending_signature"].includes(p.status))
      throw precondition("This plan is already active, so its agreement can't change.");
    const known = new Set(AGREEMENT_OPTIONS.map((o) => o.key));
    const options = Object.fromEntries(Object.entries(input.options).filter(([k]) => known.has(k)));
    await tx.update(servicePlans).set({ agreementOptions: options, status: "draft" }).where(eq(servicePlans.id, p.id));
    // an agreement already written no longer matches
    await tx.update(agreements).set({ status: "void" }).where(and(eq(agreements.planId, p.id), eq(agreements.status, "pending")));
  },
});

// ---------- Agreement & signing ----------

async function mergeFields(tx: Tx, plan: typeof servicePlans.$inferSelect) {
  const [org] = await tx
    .select()
    .from(organizations)
    .where(eq(organizations.id, plan.organizationId));
  const [cust] = await tx
    .select()
    .from(customers)
    .where(eq(customers.id, plan.customerId));
  const [addr] = plan.addressId
    ? await tx.select().from(addresses).where(eq(addresses.id, plan.addressId))
    : [];
  const items = await tx
    .select()
    .from(servicePlanItems)
    .where(eq(servicePlanItems.planId, plan.id))
    .orderBy(asc(servicePlanItems.sortOrder));
  const booked = await tx
    .select({ n: servicePlanVisits.visitNumber, dueOn: servicePlanVisits.dueOn, startsAt: jobs.startsAt })
    .from(servicePlanVisits)
    .leftJoin(jobs, eq(jobs.id, servicePlanVisits.jobId))
    .where(and(eq(servicePlanVisits.planId, plan.id), inArray(servicePlanVisits.status, ["upcoming", "job_created"])))
    .orderBy(asc(servicePlanVisits.visitNumber));
  const freq =
    plan.frequency === "custom"
      ? `Every ${plan.customEvery} ${plan.customUnit}`
      : FREQUENCY_LABEL[plan.frequency as Frequency];
  const country: CountryCode = isCountry(org.country) ? org.country : "CA";
  const regionName = COUNTRIES[country].regions.find((r) => r[0] === org.province)?.[1] ?? org.province;
  const perVisit = formatMoney(plan.perVisitSubtotalCents);
  // What each visit costs, and what it would cost without the plan: the savings are the gap, never below zero.
  const tp = termPricing(
    items.map((i) => ({ quantity: Number(i.quantity), unitPriceCents: i.unitPriceCents, taxRateBps: i.taxRateBps })),
    planDiscountOf(plan),
    plan.visitPrices,
    plan.visitsPerTerm,
  );
  const listCents = tp.standard.listCents;
  const termSavings = tp.each.reduce((s, v) => s + Math.max(0, listCents - v.priceCents), 0);
  const savings = Math.round((termSavings * 12) / Math.max(1, plan.termMonths));
  const fee = 5000;
  const kind = agreementKindFor(plan.frequency);
  const options = resolveOptions(kind, plan.agreementOptions);
  const repays = savings > 0 && options.repayment;
  const dueDays = org.settings.invoiceDueDays ?? 14;
  const contactBits = [cust.phone, cust.email].filter(Boolean);
  const companyBits = [org.phone, org.email].filter(Boolean);
  const visitsList = booked
    .map((v) => {
      const shape = tp.each[v.n - 1];
      const price = shape ? formatMoney(shape.priceCents) : perVisit;
      const saved = shape && shape.priceCents < listCents ? `, regular price ${formatMoney(listCents)}, you save ${formatMoney(listCents - shape.priceCents)}` : "";
      const when = v.startsAt
        ? format(new TZDate(v.startsAt.getTime(), org.timezone), "EEEE, MMMM d, yyyy 'at' h:mm a")
        : format(parseISO(v.dueOn), "EEEE, MMMM d, yyyy");
      return `- Visit ${v.n} of ${plan.visitsPerTerm}: ${when}, ${price} plus applicable tax${saved ? ` (${saved.slice(2)})` : ""}`;
    })
    .join("\n");
  return {
    business_name: org.name,
    company_legal_name: org.legalName || org.name,
    customer_name: cust.displayName,
    customer_contact: contactBits.length ? contactBits.join(" / ") : "the contact details on file",
    company_contact: companyBits.length ? companyBits.join(" / ") : org.name,
    company_address:
      [org.addressLine1, org.addressLine2, org.city, org.province, org.postalCode].filter(Boolean).join(", ") ||
      org.name,
    jurisdiction: regionName,
    address: addr
      ? [addr.line1, addr.city, addr.province].filter(Boolean).join(", ")
      : "the service address on file",
    services: items
      .map(
        (i) =>
          `- ${i.name}${Number(i.quantity) !== 1 ? ` × ${i.quantity}` : ""}`,
      )
      .join("\n"),
    frequency: freq,
    start_date: format(parseISO(plan.startDate), "MMMM d, yyyy"),
    term_months: String(plan.termMonths),
    visits: String(plan.visitsPerTerm),
    visits_list: visitsList || "- The visit dates will be confirmed with you.",
    price_per_visit: perVisit,
    contract_value: formatMoney(plan.contractValueCents),
    plan_savings: formatMoney(savings),
    savings_line: savings > 0 ? `**Your plan savings:** ${formatMoney(savings)} a year compared with our standard price` : "",
    ...optionFields(options, { fee: formatMoney(fee), withFee: formatMoney(savings + fee), hasSavings: repays }),
    discount_repayment:
      repays
        ? `If Customer cancels, Customer owes a one-time repayment of the ${formatMoney(savings)} discount from the standard price that Customer received for enrolling in the plan. This repayment applies no matter when Customer cancels, whether after one visit, two years, four years or more, and it is charged once.`
        : savings > 0
          ? "No repayment of any plan discount applies when Customer cancels."
          : "No repayment of any plan discount applies, because this plan has no discount.",
    in_person_fee:
      repays
        ? `An additional ${formatMoney(fee)} fee applies, for a total of ${formatMoney(savings + fee)} with the repayment above.`
        : `A ${formatMoney(fee)} fee applies.`,
    renewal_notice_days: String(plan.renewalNoticeDays),
    payment_terms:
      plan.billing === "upfront"
        ? "Payment for the whole term is due up front, before the first visit, by card, bank transfer, cash or cheque."
        : `Payment for each visit is due within ${dueDays} days of the invoice, by card, bank transfer, cash or cheque.`,
    billing:
      plan.billing === "upfront"
        ? "up front for the whole term"
        : "after each visit",
    renewal: plan.autoRenew
      ? `This plan renews automatically for another ${plan.termMonths} months at the same price unless you or we cancel before ${format(parseISO(plan.endDate), "MMMM d, yyyy")}. We'll remind you ${plan.renewalNoticeDays} days before.`
      : `This plan ends on ${format(parseISO(plan.endDate), "MMMM d, yyyy")} and does not renew automatically.`,
  };
}

export function planPublicUrl(token: string) {
  return `${appUrl()}/p/plan/${token}`;
}

/**
 * Books every visit of the plan as a real job on the calendar, so the agreement can list the exact days.
 * Each job lands at opening time on the visit's due day, or the next open day when the business is closed.
 * Nothing is sent to the customer: reminders skip jobs whose plan isn't signed yet. Safe to run twice.
 */
async function bookPlanVisits(ctx: CommandContext, p: typeof servicePlans.$inferSelect) {
  const { tx } = ctx;
  await createVisits(tx, p);
  const visits = await tx
    .select()
    .from(servicePlanVisits)
    .where(and(eq(servicePlanVisits.planId, p.id), eq(servicePlanVisits.status, "upcoming"), isNull(servicePlanVisits.jobId)))
    .orderBy(asc(servicePlanVisits.visitNumber));
  if (!visits.length) return;
  const items = await tx
    .select()
    .from(servicePlanItems)
    .where(eq(servicePlanItems.planId, p.id))
    .orderBy(asc(servicePlanItems.sortOrder));
  const first = visits[0].dueOn;
  const last = visits[visits.length - 1].dueOn;
  const rules = await loadSchedulingRules(tx, p.organizationId, parseISO(first), addDays(parseISO(last), 21));
  const DAYS = ["sun", "mon", "tue", "wed", "thu", "fri", "sat"] as const;
  const slotFor = (dueOn: string) => {
    for (let i = 0; i < 21; i++) {
      const d = addDays(parseISO(dueOn), i);
      const date = format(d, "yyyy-MM-dd");
      const hours = rules.businessHours[DAYS[d.getDay()]];
      if (!hours || rules.holidays.has(date)) continue;
      const [h, m] = hours.open.split(":").map(Number);
      return new TZDate(d.getFullYear(), d.getMonth(), d.getDate(), h, m, 0, rules.timezone);
    }
    const [y, mo, da] = dueOn.split("-").map(Number);
    return new TZDate(y, mo - 1, da, 9, 0, 0, rules.timezone);
  };
  for (const visit of visits) {
    const startsAt = new Date(slotFor(visit.dueOn).getTime());
    const vj = visitJob(items, p, visit.visitNumber);
    const job = await createJobInTx(ctx, {
      customerId: p.customerId,
      addressId: p.addressId,
      title: `${p.name} — visit ${visit.visitNumber} of ${p.visitsPerTerm} (due ${format(parseISO(visit.dueOn), "MMM d")})`,
      items: vj.items,
      discount: vj.discount,
      salespersonId: p.salespersonId,
      instructions: p.notes,
      internalNotes: null,
      indicators: [],
      customFields: undefined,
      estimateId: null,
      servicePlanVisitId: visit.id,
      startsAt,
      durationMinutes: p.visitDurationMinutes,
      assigneeIds: [],
      crewId: p.preferredCrewId,
      override: true,
    });
    await tx
      .update(servicePlanVisits)
      .set({ status: "job_created", jobId: job.id })
      .where(eq(servicePlanVisits.id, visit.id));
  }
}

/** Takes back the booked visits of a plan that has not started: cancels their jobs and clears the visits. No cancel event fires. */
async function unbookPlanVisits(ctx: CommandContext, planId: string, note: string) {
  const { tx, actor } = ctx;
  const rows = await tx
    .select({ visitId: servicePlanVisits.id, jobId: servicePlanVisits.jobId, jobStatus: jobs.status })
    .from(servicePlanVisits)
    .leftJoin(jobs, eq(jobs.id, servicePlanVisits.jobId))
    .where(eq(servicePlanVisits.planId, planId));
  for (const r of rows) {
    if (r.jobId && r.jobStatus && !["cancelled", "completed"].includes(r.jobStatus)) {
      await tx
        .update(jobs)
        .set({ status: "cancelled", cancelledAt: new Date(), cancelReason: note, servicePlanVisitId: null })
        .where(eq(jobs.id, r.jobId));
      await tx.update(jobAssignments).set({ active: false }).where(eq(jobAssignments.jobId, r.jobId));
      await tx.insert(jobStatusHistory).values({
        organizationId: actor.organizationId,
        jobId: r.jobId,
        fromStatus: r.jobStatus as never,
        toStatus: "cancelled",
        note,
        changedBy: actor.userId,
      });
    } else if (r.jobId) {
      await tx.update(jobs).set({ servicePlanVisitId: null }).where(eq(jobs.id, r.jobId));
    }
  }
  if (rows.length) await tx.delete(servicePlanVisits).where(eq(servicePlanVisits.planId, planId));
}

/** Freezes the agreement text and marks the plan as waiting for the customer's signature. */
export const preparePlanForSignature = defineCommand({
  name: "plans.prepareSignature",
  permission: ["service_plans.create", "service_plans.edit"],
  input: z.object({ id: z.uuid(), templateId: uuidOrNull }),
  run: async ({ tx, actor, emit }, input) => {
    const [p] = await tx
      .select()
      .from(servicePlans)
      .where(
        and(
          eq(servicePlans.id, input.id),
          eq(servicePlans.organizationId, actor.organizationId),
          isNull(servicePlans.deletedAt),
        ),
      );
    if (!p) throw notFound("Plan");
    if (!["draft", "pending_signature"].includes(p.status))
      throw precondition("This plan is already active.");
    const [existing] = await tx
      .select()
      .from(agreements)
      .where(
        and(eq(agreements.planId, p.id), eq(agreements.status, "pending")),
      );
    if (existing)
      return { agreementId: existing.id, url: planPublicUrl(p.publicToken) };
    await ensureRegionalTemplates(tx, actor.organizationId);
    const kind = agreementKindFor(p.frequency);
    const byCadence = kind
      ? (
          await tx
            .select()
            .from(agreementTemplates)
            .where(
              and(
                eq(agreementTemplates.organizationId, actor.organizationId),
                eq(agreementTemplates.kind, kind),
                eq(agreementTemplates.active, true),
              ),
            )
            .limit(1)
        )[0]
      : undefined;
    const template = input.templateId
      ? (
          await tx
            .select()
            .from(agreementTemplates)
            .where(
              and(
                eq(agreementTemplates.id, input.templateId),
                eq(agreementTemplates.organizationId, actor.organizationId),
              ),
            )
        )[0]
      : (byCadence ?? (await ensureDefaultTemplate(tx, actor.organizationId)));
    if (!template) throw notFound("Agreement template");
    // The days and prices in the agreement are real bookings, made now and taken back if the terms change.
    await bookPlanVisits({ tx, actor, emit } as CommandContext, p);
    // Rendered twice: a switched-on clause can carry a merge field of its own (the touch-up clause names the company contact).
    const fields = await mergeFields(tx, p);
    const body = tidyTerms(renderAgreement(renderAgreement(template.body, fields), fields));
    const left = /\{\{\s*[a-z_]+\s*\}\}|\[[A-Z][A-Z /$-]{2,}\]/.exec(body);
    if (left)
      throw precondition(
        `This agreement still has a blank (${left[0]}). Edit the template so every blank is a merge field, then try again.`,
      );
    const [a] = await tx
      .insert(agreements)
      .values({
        organizationId: actor.organizationId,
        planId: p.id,
        templateId: template.id,
        templateVersion: template.version,
        renderedBody: body,
        bodyHash: createHash("sha256").update(body).digest("hex"),
      })
      .returning({ id: agreements.id });
    await tx
      .update(servicePlans)
      .set({ status: "pending_signature", sentAt: p.sentAt ?? new Date() })
      .where(eq(servicePlans.id, p.id));
    await emit({
      type: "service_plan.sent",
      entityType: "service_plan",
      entityId: p.id,
      payload: { customerId: p.customerId },
    });
    return { agreementId: a.id, url: planPublicUrl(p.publicToken) };
  },
});

export async function emailPlanForSignature(actor: Actor, planId: string) {
  const prep = await preparePlanForSignature(actor, {
    id: planId,
    templateId: null,
  });
  if (!prep.ok)
    return { ok: false as const, message: prep.error.message, url: null };
  const p = await getPlan(actor, planId);
  if (!p.customer.email)
    return {
      ok: false as const,
      message:
        "This customer has no email. Copy the link and send it yourself.",
      url: prep.data.url,
    };
  const mail = await sendEmail({
    organizationId: actor.organizationId,
    to: p.customer.email,
    subject: `Your maintenance plan from ${actor.organizationName}`,
    category: "service_plan.agreement",
    entityType: "service_plan",
    entityId: planId,
    html: emailLayout({
      businessName: actor.organizationName,
      heading: "Review and sign your maintenance plan",
      bodyHtml: `<p>Hi ${escapeHtml(p.customer.displayName.split(" ")[0])},</p><p>Here's your <strong>${escapeHtml(p.plan.name)}</strong>: ${p.plan.visitsPerTerm} visits for ${formatMoney(p.plan.perVisitSubtotalCents)} each (plus tax). Please review the agreement and sign online.</p>`,
      action: { label: "Review & sign", url: prep.data.url },
    }),
  });
  if (mail.status !== "sent")
    return {
      ok: false as const,
      message:
        mail.status === "not_sent"
          ? "Email isn't connected, so nothing was sent. Copy the link and send it yourself."
          : `The email failed: ${mail.error}`,
      url: prep.data.url,
    };
  return {
    ok: true as const,
    message: "Agreement emailed",
    url: prep.data.url,
  };
}

/** Creates the plan's visits and starts it. Called when the agreement is signed (online or on paper). */
async function activateInTx(
  ctx: CommandContext,
  planId: string,
  sig: { signatureId: string | null; offline: boolean; noAgreement?: boolean },
) {
  const { tx, actor, emit } = ctx;
  const [lock] = await tx.execute<{ id: string }>(
    sql`select id from service_plans where id = ${planId} and organization_id = ${actor.organizationId} for update`,
  );
  if (!lock) throw notFound("Plan");
  const [p] = await tx
    .select()
    .from(servicePlans)
    .where(eq(servicePlans.id, planId));
  if (p.status === "active") return { alreadyActive: true };
  if (!["draft", "pending_signature"].includes(p.status))
    throw precondition("This plan can't be activated.");
  const now = new Date();
  const [agr] = await tx
    .select()
    .from(agreements)
    .where(and(eq(agreements.planId, p.id), eq(agreements.status, "pending")))
    .orderBy(desc(agreements.createdAt))
    .limit(1);
  if (agr && sig.noAgreement)
    // Started without an agreement: an unsigned one waiting on the customer is withdrawn.
    await tx.update(agreements).set({ status: "void" }).where(eq(agreements.id, agr.id));
  else if (agr)
    await tx
      .update(agreements)
      .set({
        status: "signed",
        signatureId: sig.signatureId,
        signedOffline: sig.offline,
        signedAt: now,
      })
      .where(eq(agreements.id, agr.id));
  await tx
    .update(servicePlans)
    .set({ status: "active", signedAt: now, activatedAt: now })
    .where(eq(servicePlans.id, p.id));
  await createVisits(tx, p);
  if (p.billing === "upfront") await createUpfrontInvoice(ctx, p);
  await emit({
    type: "service_plan.signed",
    entityType: "service_plan",
    entityId: p.id,
    payload: {
      customerId: p.customerId,
      contractValueCents: p.contractValueCents,
      offline: sig.offline,
      noAgreement: Boolean(sig.noAgreement),
    },
  });
  return { alreadyActive: false };
}

async function createVisits(tx: Tx, p: typeof servicePlans.$inferSelect) {
  const dates = visitDates(
    p.startDate,
    p.endDate,
    p.frequency as Frequency,
    p.customEvery,
    p.customUnit as Unit | null,
  );
  if (!dates.length) return;
  await tx
    .insert(servicePlanVisits)
    .values(
      dates.map((d, i) => ({
        organizationId: p.organizationId,
        planId: p.id,
        visitNumber: i + 1,
        dueOn: d,
      })),
    )
    .onConflictDoNothing();
}

async function createUpfrontInvoice(
  ctx: CommandContext,
  p: typeof servicePlans.$inferSelect,
) {
  const { tx, actor } = ctx;
  const items = await tx
    .select()
    .from(servicePlanItems)
    .where(eq(servicePlanItems.planId, p.id))
    .orderBy(asc(servicePlanItems.sortOrder));
  // The whole term at once: the services times the visits, brought to the sum of every visit's price,
  // so a cheaper first clean or a pricier one is in the invoice exactly as it was in the agreement.
  const shape = shapeVisit(
    items.map((i) => ({ ...i, quantity: Number(i.quantity) * p.visitsPerTerm })),
    { type: "none" },
    p.contractValueCents,
  );
  const lines = shape.lines.map((l) =>
    "adjustment" in l
      ? { serviceId: null, name: ADJUSTMENT_NAME, description: null, quantity: 1, unitPriceCents: l.unitPriceCents, taxRateBps: l.taxRateBps, durationMinutes: null, optional: false, selected: true }
      : { serviceId: l.serviceId, name: l.name, description: l.description, quantity: l.quantity, unitPriceCents: l.unitPriceCents, taxRateBps: l.taxRateBps, durationMinutes: null, optional: false, selected: true },
  );
  const termDiscount = shape.discountCents > 0 ? ({ type: "amount", cents: shape.discountCents } as const) : null;
  const t = totalsFor(lines, termDiscount);
  const number = await nextNumber(tx, actor.organizationId, "invoice");
  const [inv] = await tx
    .insert(invoices)
    .values({
      organizationId: actor.organizationId,
      number,
      customerId: p.customerId,
      servicePlanId: p.id,
      addressId: p.addressId,
      status: "draft",
      dueDate: format(addDays(new Date(), 14), "yyyy-MM-dd"),
      discountType: termDiscount ? "amount" : "none",
      discountValue: termDiscount ? termDiscount.cents : 0,
      subtotalCents: t.subtotalCents,
      discountCents: t.discountCents,
      taxCents: t.taxCents,
      totalCents: t.totalCents,
      notes: `${p.name} — ${p.visitsPerTerm} visits, ${p.startDate} to ${p.endDate}`,
      publicToken: generateToken(24),
      createdBy: actor.userId,
    })
    .returning({ id: invoices.id });
  const { invoiceItems } = await import("@/server/db/schema");
  await tx
    .insert(invoiceItems)
    .values(
      lines.map((l, idx) => ({
        organizationId: actor.organizationId,
        invoiceId: inv.id,
        name: l.name,
        description: l.description,
        quantity: l.quantity,
        unitPriceCents: l.unitPriceCents,
        taxRateBps: l.taxRateBps,
        lineTotalCents: t.lineTotals[idx],
        sortOrder: idx,
      })),
    );
  await issueInTx(ctx, inv.id);
}

export const activatePlanOffline = defineCommand({
  name: "plans.activateOffline",
  permission: "service_plans.edit",
  input: z.object({
    id: z.uuid(),
    confirm: z.literal(true, {
      error: "Confirm the customer signed a paper copy",
    }),
  }),
  run: async (ctx, input) => {
    // make sure there's an agreement record to attach the offline signature to
    const [p] = await ctx.tx
      .select()
      .from(servicePlans)
      .where(
        and(
          eq(servicePlans.id, input.id),
          eq(servicePlans.organizationId, ctx.actor.organizationId),
        ),
      );
    if (!p) throw notFound("Plan");
    if (p.status === "draft")
      await preparePlanForSignature.inTx(ctx, {
        id: input.id,
        templateId: null,
      });
    return activateInTx(ctx, input.id, { signatureId: null, offline: true });
  },
});

/**
 * Starts a plan the customer agreed to before Squall (or by word of mouth), with no agreement on file.
 * Sends the customer nothing: no agreement, no signature request, no email or text.
 */
export const startPlanWithoutAgreement = defineCommand({
  name: "plans.startWithoutAgreement",
  permission: "service_plans.edit",
  input: z.object({
    id: z.uuid(),
    confirm: z.literal(true, { error: "Confirm starting the plan without an agreement" }),
  }),
  run: async (ctx, input) => activateInTx(ctx, input.id, { signatureId: null, offline: true, noAgreement: true }),
});

export async function getPublicPlan(token: string) {
  const db = systemDb();
  const [row] = await db
    .select({ plan: servicePlans, org: organizations, customer: customers })
    .from(servicePlans)
    .innerJoin(organizations, eq(organizations.id, servicePlans.organizationId))
    .innerJoin(customers, eq(customers.id, servicePlans.customerId))
    .where(
      and(eq(servicePlans.publicToken, token), isNull(servicePlans.deletedAt)),
    );
  if (!row || row.plan.status === "draft") return null;
  const [agr] = await db
    .select()
    .from(agreements)
    .where(
      and(
        eq(agreements.planId, row.plan.id),
        inArray(agreements.status, ["pending", "signed"]),
      ),
    )
    .orderBy(desc(agreements.createdAt))
    .limit(1);
  const items = await db
    .select()
    .from(servicePlanItems)
    .where(eq(servicePlanItems.planId, row.plan.id))
    .orderBy(asc(servicePlanItems.sortOrder));
  return { ...row, agreement: agr ?? null, items };
}

export const signPlanInput = z.object({
  token: z.string().min(10),
  signerName: z.string().trim().min(2, "Type your full name").max(120),
  signatureImage: z
    .string()
    .max(200_000)
    .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, "Draw your signature"),
  agree: z.literal(true, { error: "Please agree to the terms" }),
});

export async function signPlan(
  raw: z.input<typeof signPlanInput>,
  meta: { ip: string | null; userAgent: string | null },
) {
  const input = signPlanInput.parse(raw);
  const pub = await getPublicPlan(input.token);
  if (!pub || !pub.agreement) throw notFound("Agreement");
  if (pub.plan.status === "active") return { alreadyActive: true };
  if (
    pub.plan.status !== "pending_signature" ||
    pub.agreement.status !== "pending"
  )
    throw precondition(
      "This agreement can no longer be signed. Please contact us.",
    );
  const cmd = defineCommand({
    name: "plans.signPublic",
    permission: null,
    input: z.object({}),
    run: async (ctx) => {
      const [s] = await ctx.tx
        .insert(signatures)
        .values({
          organizationId: pub.org.id,
          entityType: "agreement",
          entityId: pub.agreement!.id,
          signerName: input.signerName,
          signerEmail: pub.customer.email,
          imageData: input.signatureImage,
          documentHash: pub.agreement!.bodyHash,
          ip: meta.ip,
          userAgent: meta.userAgent,
        })
        .returning({ id: signatures.id });
      return activateInTx(ctx, pub.plan.id, {
        signatureId: s.id,
        offline: false,
      });
    },
  });
  return cmd.orThrow(systemActor(pub.org), {});
}

/** The customer signs on the owner's phone or tablet, in person. Same agreement text and record as the emailed link. */
export const signPlanInPerson = defineCommand({
  name: "plans.signInPerson",
  permission: "service_plans.edit",
  input: signPlanInput.omit({ token: true }).extend({ id: z.uuid() }),
  run: async (ctx, input) => {
    const { tx, actor } = ctx;
    const [p] = await tx
      .select()
      .from(servicePlans)
      .where(and(eq(servicePlans.id, input.id), eq(servicePlans.organizationId, actor.organizationId), isNull(servicePlans.deletedAt)));
    if (!p) throw notFound("Plan");
    if (p.status === "active") return { alreadyActive: true };
    const [agr] = await tx
      .select()
      .from(agreements)
      .where(and(eq(agreements.planId, p.id), eq(agreements.status, "pending")))
      .orderBy(desc(agreements.createdAt))
      .limit(1);
    if (p.status !== "pending_signature" || !agr)
      throw precondition("Prepare the agreement first, then have the customer sign it.");
    const [cust] = await tx.select({ email: customers.email }).from(customers).where(eq(customers.id, p.customerId));
    const [s] = await tx
      .insert(signatures)
      .values({
        organizationId: actor.organizationId,
        entityType: "agreement",
        entityId: agr.id,
        signerName: input.signerName,
        signerEmail: cust?.email ?? null,
        imageData: input.signatureImage,
        documentHash: agr.bodyHash,
        ip: null,
        userAgent: "in person",
      })
      .returning({ id: signatures.id });
    return activateInTx(ctx, p.id, { signatureId: s.id, offline: false });
  },
});

// ---------- Cancel ----------

export const cancelPlan = defineCommand({
  name: "plans.cancel",
  permission: "service_plans.cancel",
  input: z.object({
    id: z.uuid(),
    reason: z.string().trim().min(2, "Give a reason").max(500),
  }),
  run: async ({ tx, actor, emit }, input) => {
    const [p] = await tx
      .select()
      .from(servicePlans)
      .where(
        and(
          eq(servicePlans.id, input.id),
          eq(servicePlans.organizationId, actor.organizationId),
        ),
      );
    if (!p) throw notFound("Plan");
    if (["cancelled", "expired", "renewed"].includes(p.status))
      return { cancelledJobs: 0 };
    await tx
      .update(servicePlans)
      .set({
        status: "cancelled",
        cancelledAt: new Date(),
        cancelReason: input.reason,
      })
      .where(eq(servicePlans.id, p.id));
    await tx
      .update(agreements)
      .set({ status: "void" })
      .where(
        and(eq(agreements.planId, p.id), eq(agreements.status, "pending")),
      );
    // Future visits: cancel the visit and any job not yet started
    const open = await tx
      .select({ visit: servicePlanVisits, jobStatus: jobs.status })
      .from(servicePlanVisits)
      .leftJoin(jobs, eq(jobs.id, servicePlanVisits.jobId))
      .where(
        and(
          eq(servicePlanVisits.planId, p.id),
          inArray(servicePlanVisits.status, ["upcoming", "job_created"]),
        ),
      );
    let cancelledJobs = 0;
    for (const { visit, jobStatus } of open) {
      if (
        visit.jobId &&
        jobStatus &&
        ["unscheduled", "scheduled", "rescheduled"].includes(jobStatus)
      ) {
        await tx
          .update(jobs)
          .set({
            status: "cancelled",
            cancelledAt: new Date(),
            cancelReason: `Plan cancelled: ${input.reason}`,
          })
          .where(eq(jobs.id, visit.jobId));
        await tx
          .update(jobAssignments)
          .set({ active: false })
          .where(eq(jobAssignments.jobId, visit.jobId));
        await tx
          .insert(jobStatusHistory)
          .values({
            organizationId: actor.organizationId,
            jobId: visit.jobId,
            fromStatus: jobStatus as never,
            toStatus: "cancelled",
            note: "Service plan cancelled",
            changedBy: actor.userId,
          });
        cancelledJobs++;
      }
      if (
        !visit.jobId ||
        (jobStatus &&
          ["unscheduled", "scheduled", "rescheduled"].includes(jobStatus))
      ) {
        await tx
          .update(servicePlanVisits)
          .set({ status: "cancelled" })
          .where(eq(servicePlanVisits.id, visit.id));
      }
    }
    await emit({
      type: "service_plan.cancelled",
      entityType: "service_plan",
      entityId: p.id,
      payload: {
        reason: input.reason,
        customerId: p.customerId,
        cancelledJobs,
      },
    });
    return { cancelledJobs };
  },
});

export const skipVisit = defineCommand({
  name: "plans.skipVisit",
  permission: "service_plans.edit",
  input: z.object({ visitId: z.uuid() }),
  run: async ({ tx, actor }, input) => {
    const [v] = await tx
      .select()
      .from(servicePlanVisits)
      .where(
        and(
          eq(servicePlanVisits.id, input.visitId),
          eq(servicePlanVisits.organizationId, actor.organizationId),
        ),
      );
    if (!v) throw notFound("Visit");
    if (v.status !== "upcoming")
      throw precondition(
        "Only visits without a job can be skipped. Cancel the job instead.",
      );
    await tx
      .update(servicePlanVisits)
      .set({ status: "skipped" })
      .where(eq(servicePlanVisits.id, v.id));
  },
});

// ---------- Automation: job generation, visit tracking, renewals ----------

/**
 * Creates an unscheduled job for every active-plan visit due within `lookaheadDays`.
 * Safe to run any number of times: a visit is locked, checked and linked to exactly one job.
 */
export async function generateDueVisitJobs(
  organizationId: string,
  opts: { lookaheadDays?: number; today?: string } = {},
) {
  const db = systemDb();
  const [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, organizationId));
  if (!org) return 0;
  const today = opts.today ?? localParts(new Date(), org.timezone).date;
  const horizon = format(
    addDays(parseISO(today), opts.lookaheadDays ?? 30),
    "yyyy-MM-dd",
  );
  const actor = systemActor(org);
  let created = 0;
  const due = await db
    .select({ id: servicePlanVisits.id })
    .from(servicePlanVisits)
    .innerJoin(servicePlans, eq(servicePlans.id, servicePlanVisits.planId))
    .where(
      and(
        eq(servicePlanVisits.organizationId, organizationId),
        eq(servicePlanVisits.status, "upcoming"),
        isNull(servicePlanVisits.jobId),
        lte(servicePlanVisits.dueOn, horizon),
        eq(servicePlans.status, "active"),
      ),
    )
    .orderBy(asc(servicePlanVisits.dueOn))
    .limit(500);
  for (const { id } of due) {
    const cmd = defineCommand({
      name: "plans.generateVisitJob",
      permission: null,
      input: z.object({}),
      run: async (ctx) => {
        const [v] = await ctx.tx.execute<{ id: string }>(
          sql`select id from service_plan_visits where id = ${id} and status = 'upcoming' and job_id is null for update skip locked`,
        );
        if (!v) return false;
        const [visit] = await ctx.tx
          .select()
          .from(servicePlanVisits)
          .where(eq(servicePlanVisits.id, id));
        const [p] = await ctx.tx
          .select()
          .from(servicePlans)
          .where(eq(servicePlans.id, visit.planId));
        if (p.status !== "active") return false;
        const items = await ctx.tx
          .select()
          .from(servicePlanItems)
          .where(eq(servicePlanItems.planId, p.id))
          .orderBy(asc(servicePlanItems.sortOrder));
        const vj = visitJob(items, p, visit.visitNumber);
        const job = await createJobInTx(ctx, {
          customerId: p.customerId,
          addressId: p.addressId,
          title: `${p.name} — visit ${visit.visitNumber} of ${p.visitsPerTerm} (due ${format(parseISO(visit.dueOn), "MMM d")})`,
          items: vj.items,
          discount: vj.discount,
          salespersonId: p.salespersonId,
          instructions: p.notes,
          internalNotes: null,
          indicators: [],
          customFields: undefined,
          estimateId: null,
          servicePlanVisitId: visit.id,
          startsAt: null,
          durationMinutes: p.visitDurationMinutes,
          assigneeIds: [],
          crewId: p.preferredCrewId,
          override: true,
        });
        await ctx.tx
          .update(servicePlanVisits)
          .set({ status: "job_created", jobId: job.id })
          .where(eq(servicePlanVisits.id, visit.id));
        await ctx.emit({
          type: "service_plan.visit_job_created",
          entityType: "service_plan",
          entityId: p.id,
          payload: { visitId: visit.id, jobId: job.id, dueOn: visit.dueOn },
        });
        return true;
      },
    });
    if (await cmd.orThrow(actor, {})) created++;
  }
  if (created) scheduleEventProcessing();
  return created;
}

/** Keeps visits in step with their jobs, and bills per-visit plans when a visit's job is completed. */
export async function onPlanJobEvent(
  organizationId: string,
  jobId: string,
  type: string,
) {
  const db = systemDb();
  const [job] = await db.select().from(jobs).where(eq(jobs.id, jobId));
  if (!job?.servicePlanVisitId) return "skipped" as const;
  const [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, organizationId));
  const actor = systemActor(org);
  await withSystemTenant({ organizationId }, async (tx) => {
    const [visit] = await tx
      .select()
      .from(servicePlanVisits)
      .where(eq(servicePlanVisits.id, job.servicePlanVisitId!));
    const [plan] = await tx
      .select()
      .from(servicePlans)
      .where(eq(servicePlans.id, visit.planId));
    if (type === "job.completed") {
      await tx
        .update(servicePlanVisits)
        .set({
          status: "completed",
          completedAt: job.completedAt ?? new Date(),
        })
        .where(eq(servicePlanVisits.id, visit.id));
    } else if (type === "job.reopened") {
      await tx
        .update(servicePlanVisits)
        .set({ status: "job_created", completedAt: null })
        .where(eq(servicePlanVisits.id, visit.id));
    } else if (type === "job.cancelled" && visit.status !== "cancelled") {
      await tx
        .update(servicePlanVisits)
        .set({ status: "skipped" })
        .where(eq(servicePlanVisits.id, visit.id));
    }
    void plan;
  });
  if (type === "job.completed") {
    const [plan] = await db
      .select()
      .from(servicePlans)
      .innerJoin(
        servicePlanVisits,
        eq(servicePlanVisits.planId, servicePlans.id),
      )
      .where(eq(servicePlanVisits.id, job.servicePlanVisitId));
    if (plan.service_plans.billing === "per_visit") {
      const { createInvoiceFromJob } = await import("../invoices");
      const inv = await createInvoiceFromJob(actor, { jobId });
      if (inv.ok) {
        const issue = defineCommand({
          name: "plans.issueVisitInvoice",
          permission: null,
          input: z.object({}),
          run: (ctx) => issueInTx(ctx, inv.data.id),
        });
        await issue.orThrow(actor, {});
      }
    }
  }
  return "done" as const;
}

/** Renewal reminders, auto-renewals and expiries. Idempotent: each plan renews into exactly one successor. */
export async function processRenewals(
  organizationId: string,
  opts: { today?: string } = {},
) {
  const db = systemDb();
  const [org] = await db
    .select()
    .from(organizations)
    .where(eq(organizations.id, organizationId));
  if (!org) return { reminded: 0, renewed: 0, expired: 0 };
  const today = opts.today ?? localParts(new Date(), org.timezone).date;
  const actor = systemActor(org);
  const result = { reminded: 0, renewed: 0, expired: 0 };
  const active = await db
    .select()
    .from(servicePlans)
    .where(
      and(
        eq(servicePlans.organizationId, organizationId),
        eq(servicePlans.status, "active"),
        isNull(servicePlans.deletedAt),
      ),
    );
  for (const p of active) {
    const noticeDate = format(
      addDays(parseISO(p.endDate), -p.renewalNoticeDays),
      "yyyy-MM-dd",
    );
    if (!p.renewalReminderSentAt && today >= noticeDate && today < p.endDate) {
      const upd = await db
        .update(servicePlans)
        .set({ renewalReminderSentAt: new Date() })
        .where(
          and(
            eq(servicePlans.id, p.id),
            isNull(servicePlans.renewalReminderSentAt),
          ),
        )
        .returning({ id: servicePlans.id });
      if (upd.length) {
        result.reminded++;
        await db.execute(
          sql`insert into domain_events (organization_id, type, entity_type, entity_id, payload) values (${organizationId}, 'service_plan.renewal_due', 'service_plan', ${p.id}, ${JSON.stringify({ customerId: p.customerId, endDate: p.endDate, autoRenew: p.autoRenew })}::jsonb)`,
        );
        await notifyMembersWithPermission(
          organizationId,
          "service_plans.view",
          {
            type: "service_plan.renewal_due",
            title: `Plan #${p.number} ${p.autoRenew ? "renews" : "ends"} on ${format(parseISO(p.endDate), "MMM d")}`,
            body: p.name,
            link: `/service-plans/${p.id}`,
          },
        );
      }
    }
    if (today >= p.endDate) {
      const cmd = defineCommand({
        name: "plans.renewOrExpire",
        permission: null,
        input: z.object({}),
        run: async (ctx) => {
          const [lock] = await ctx.tx.execute<{ id: string; status: string }>(
            sql`select id, status from service_plans where id = ${p.id} for update`,
          );
          if (lock.status !== "active") return "none";
          if (!p.autoRenew) {
            await ctx.tx
              .update(servicePlans)
              .set({ status: "expired" })
              .where(eq(servicePlans.id, p.id));
            await ctx.emit({
              type: "service_plan.expired",
              entityType: "service_plan",
              entityId: p.id,
              payload: { customerId: p.customerId },
            });
            return "expired";
          }
          const number = await nextNumber(ctx.tx, organizationId, "plan");
          const startDate = p.endDate;
          const endDate = termEnd(startDate, p.termMonths);
          const dates = visitDates(
            startDate,
            endDate,
            p.frequency as Frequency,
            p.customEvery,
            p.customUnit as Unit | null,
          );
          const {
            id: _id,
            number: _n,
            publicToken: _t,
            createdAt: _c,
            updatedAt: _u,
            ...rest
          } = p;
          void [_id, _n, _t, _c, _u];
          const [next] = await ctx.tx
            .insert(servicePlans)
            .values({
              ...rest,
              number,
              status: "active",
              startDate,
              endDate,
              visitsPerTerm: dates.length,
              contractValueCents: p.perVisitSubtotalCents * dates.length,
              // one-off visit prices belong to the term they were agreed for
              visitPrices: {},
              publicToken: generateToken(24),
              renewedFromId: p.id,
              renewedToId: null,
              renewalReminderSentAt: null,
              activatedAt: new Date(),
              sentAt: null,
            })
            .onConflictDoNothing({ target: servicePlans.renewedFromId })
            .returning();
          if (!next) return "none";
          const items = await ctx.tx
            .select()
            .from(servicePlanItems)
            .where(eq(servicePlanItems.planId, p.id));
          if (items.length)
            await ctx.tx
              .insert(servicePlanItems)
              .values(
                items.map(({ id: _i, planId: _p, ...it }) => ({
                  ...it,
                  planId: next.id,
                })),
              );
          await ctx.tx
            .update(servicePlans)
            .set({ status: "renewed", renewedToId: next.id })
            .where(eq(servicePlans.id, p.id));
          await createVisits(ctx.tx, next);
          if (next.billing === "upfront") await createUpfrontInvoice(ctx, next);
          await ctx.emit({
            type: "service_plan.renewed",
            entityType: "service_plan",
            entityId: next.id,
            payload: {
              fromId: p.id,
              customerId: p.customerId,
              contractValueCents: next.contractValueCents,
            },
          });
          return "renewed";
        },
      });
      const r = await cmd.orThrow(actor, {});
      if (r === "renewed") result.renewed++;
      if (r === "expired") result.expired++;
    }
  }
  return result;
}

// ---------- Queries ----------

const nextVisit = sql<
  string | null
>`(select min(v.due_on)::text from service_plan_visits v where v.plan_id = ${q(servicePlans.id)} and v.status in ('upcoming','job_created'))`;
const remaining = sql<number>`(select count(*)::int from service_plan_visits v where v.plan_id = ${q(servicePlans.id)} and v.status in ('upcoming','job_created'))`;
const completedVisits = sql<number>`(select count(*)::int from service_plan_visits v where v.plan_id = ${q(servicePlans.id)} and v.status = 'completed')`;

export async function listPlans(
  actor: Actor,
  f: { status?: string; q?: string } = {},
) {
  return query(actor, "service_plans.view", async (tx) => {
    const rows = await tx
      .select({
        plan: servicePlans,
        customerName: customers.displayName,
        nextVisit,
        remaining,
        completedVisits,
      })
      .from(servicePlans)
      .innerJoin(customers, eq(customers.id, servicePlans.customerId))
      .where(
        and(
          eq(servicePlans.organizationId, actor.organizationId),
          isNull(servicePlans.deletedAt),
          f.status && f.status !== "all"
            ? f.status === "pending"
              ? inArray(servicePlans.status, ["draft", "pending_signature"])
              : f.status === "ended"
                ? inArray(servicePlans.status, ["expired", "renewed"])
                : eq(servicePlans.status, f.status as never)
            : undefined,
          f.q
            ? sql`(${customers.displayName} ilike ${"%" + f.q + "%"} or ${servicePlans.name} ilike ${"%" + f.q + "%"})`
            : undefined,
        ),
      )
      .orderBy(
        sql`case ${servicePlans.status} when 'active' then 0 when 'pending_signature' then 1 when 'draft' then 2 else 3 end`,
        asc(nextVisit),
        desc(servicePlans.createdAt),
      )
      .limit(500);
    return rows.map((r) => ({
      ...r,
      annualCents: Math.round(
        r.plan.perVisitSubtotalCents *
          visitsPerYear(
            r.plan.frequency as Frequency,
            r.plan.customEvery,
            r.plan.customUnit as Unit | null,
          ),
      ),
    }));
  });
}

export async function getPlan(actor: Actor, id: string) {
  return query(actor, "service_plans.view", async (tx) => {
    const [row] = await tx
      .select({ plan: servicePlans, customer: customers, address: addresses })
      .from(servicePlans)
      .innerJoin(customers, eq(customers.id, servicePlans.customerId))
      .leftJoin(addresses, eq(addresses.id, servicePlans.addressId))
      .where(
        and(
          eq(servicePlans.id, id),
          eq(servicePlans.organizationId, actor.organizationId),
          isNull(servicePlans.deletedAt),
        ),
      );
    if (!row) throw notFound("Plan");
    const [items, visits, agrs] = await Promise.all([
      tx
        .select()
        .from(servicePlanItems)
        .where(eq(servicePlanItems.planId, id))
        .orderBy(asc(servicePlanItems.sortOrder)),
      tx
        .select({
          visit: servicePlanVisits,
          jobStatus: jobs.status,
          jobNumber: jobs.number,
          jobStartsAt: jobs.startsAt,
          jobTotal: jobs.totalCents,
        })
        .from(servicePlanVisits)
        .leftJoin(jobs, eq(jobs.id, servicePlanVisits.jobId))
        .where(eq(servicePlanVisits.planId, id))
        .orderBy(asc(servicePlanVisits.visitNumber)),
      tx
        .select({
          agreement: agreements,
          signerName: signatures.signerName,
          signatureImage: signatures.imageData,
        })
        .from(agreements)
        .leftJoin(signatures, eq(signatures.id, agreements.signatureId))
        .where(eq(agreements.planId, id))
        .orderBy(desc(agreements.createdAt)),
    ]);
    return {
      ...row,
      items,
      visits,
      agreements: agrs,
      publicUrl: planPublicUrl(row.plan.publicToken),
      annualCents: Math.round(
        row.plan.perVisitSubtotalCents *
          visitsPerYear(
            row.plan.frequency as Frequency,
            row.plan.customEvery,
            row.plan.customUnit as Unit | null,
          ),
      ),
    };
  });
}

/**
 * Plan analytics. ARR (docs/PRODUCT_SPEC.md §7) = Σ over active plans of pre-tax per-visit price × visits per year.
 * Historical ARR at a month end counts plans that were active on that date.
 */
export async function planAnalytics(actor: Actor, today: string) {
  return query(actor, "service_plans.view", async (tx) => {
    const plans = await tx
      .select({ plan: servicePlans })
      .from(servicePlans)
      .where(
        and(
          eq(servicePlans.organizationId, actor.organizationId),
          isNull(servicePlans.deletedAt),
        ),
      );
    const items = plans.length
      ? await tx
          .select()
          .from(servicePlanItems)
          .where(
            inArray(
              servicePlanItems.planId,
              plans.map((p) => p.plan.id),
            ),
          )
      : [];
    const annual = (p: typeof servicePlans.$inferSelect) =>
      p.perVisitSubtotalCents *
      visitsPerYear(
        p.frequency as Frequency,
        p.customEvery,
        p.customUnit as Unit | null,
      );
    const active = plans
      .map((p) => p.plan)
      .filter((p) => p.status === "active");
    const pending = plans
      .map((p) => p.plan)
      .filter((p) => p.status === "pending_signature" || p.status === "draft");
    const arr = Math.round(active.reduce((s, p) => s + annual(p), 0));
    const in60 = format(addDays(parseISO(today), 60), "yyyy-MM-dd");
    const renewals = active.filter(
      (p) => p.endDate >= today && p.endDate <= in60,
    );
    // ARR history: month ends for last 12 months
    const history: { month: string; arrCents: number }[] = [];
    for (let i = 11; i >= 0; i--) {
      const d = new Date(`${today.slice(0, 7)}-01T00:00:00Z`);
      d.setUTCMonth(d.getUTCMonth() - i + 1);
      d.setUTCDate(0);
      const at = d.toISOString().slice(0, 10);
      const atTs = new Date(`${at}T23:59:59Z`);
      const v = plans
        .map((p) => p.plan)
        .filter(
          (p) =>
            p.activatedAt &&
            p.activatedAt <= atTs &&
            p.startDate <= at &&
            p.endDate > at &&
            (!p.cancelledAt || p.cancelledAt > atTs),
        )
        .reduce((s, p) => s + annual(p), 0);
      history.push({ month: at.slice(0, 7), arrCents: Math.round(v) });
    }
    // service-line mix: share of each active plan's annual value by item (pre-discount share)
    const mix = new Map<string, number>();
    for (const p of active) {
      const its = items.filter((i) => i.planId === p.id);
      const gross =
        its.reduce((s, i) => s + Number(i.quantity) * i.unitPriceCents, 0) || 1;
      for (const i of its)
        mix.set(
          i.name,
          (mix.get(i.name) ?? 0) +
            (annual(p) * (Number(i.quantity) * i.unitPriceCents)) / gross,
        );
    }
    const freq = new Map<string, { count: number; arrCents: number }>();
    for (const p of active) {
      const k =
        p.frequency === "custom"
          ? `Every ${p.customEvery} ${p.customUnit}`
          : FREQUENCY_LABEL[p.frequency as Frequency];
      const cur = freq.get(k) ?? { count: 0, arrCents: 0 };
      freq.set(k, { count: cur.count + 1, arrCents: cur.arrCents + annual(p) });
    }
    const [remainingVisits] = await tx.execute<{
      n: number;
      value: number;
    }>(sql`
      select count(*)::int as n, coalesce(sum(p.per_visit_subtotal_cents),0)::bigint as value
      from service_plan_visits v join service_plans p on p.id = v.plan_id
      where v.organization_id = ${actor.organizationId} and p.status = 'active' and v.status in ('upcoming','job_created')`);
    const revenueByYear = await tx.execute<{
      year: string;
      revenue: number;
    }>(sql`
      select to_char(j.completed_at, 'YYYY') as year, sum(j.subtotal_cents - j.discount_cents)::bigint as revenue
      from jobs j where j.organization_id = ${actor.organizationId} and j.service_plan_visit_id is not null and j.status = 'completed' and j.deleted_at is null
      group by 1 order by 1`);
    const ago90 = new Date(
      `${format(addDays(parseISO(today), -90), "yyyy-MM-dd")}T00:00:00Z`,
    );
    const cancelled90 = plans
      .map((p) => p.plan)
      .filter(
        (p) =>
          p.status === "cancelled" && p.cancelledAt && p.cancelledAt >= ago90,
      ).length;
    const in14 = format(addDays(parseISO(today), 14), "yyyy-MM-dd");
    const [due14] = await tx.execute<{ plans: number; visits: number }>(sql`
      select count(distinct v.plan_id)::int as plans, count(*)::int as visits
      from service_plan_visits v join service_plans p on p.id = v.plan_id
      where v.organization_id = ${actor.organizationId} and p.status = 'active' and p.deleted_at is null
        and v.status in ('upcoming','job_created') and v.due_on >= ${today}::date and v.due_on <= ${in14}::date`);
    const statusCounts = {
      active: active.length,
      pending: pending.length,
      cancelled: plans.filter((p) => p.plan.status === "cancelled").length,
      ended: plans.filter((p) => p.plan.status === "expired" || p.plan.status === "renewed").length,
      all: plans.length,
    };
    return {
      statusCounts,
      averageAnnualCents: active.length ? Math.round(arr / active.length) : 0,
      churn90: {
        cancelled: cancelled90,
        pct:
          active.length + cancelled90 > 0
            ? Math.round((cancelled90 / (active.length + cancelled90)) * 1000) /
              10
            : 0,
      },
      dueNext14: { plans: Number(due14.plans), visits: Number(due14.visits) },
      activeCount: active.length,
      pendingCount: pending.length,
      pendingValueCents: pending.reduce((s, p) => s + p.contractValueCents, 0),
      arrCents: arr,
      contractValueCents: active.reduce((s, p) => s + p.contractValueCents, 0),
      renewals60: renewals.map((p) => ({
        id: p.id,
        number: p.number,
        name: p.name,
        endDate: p.endDate,
        autoRenew: p.autoRenew,
        annualCents: Math.round(annual(p)),
      })),
      history,
      serviceMix: [...mix.entries()]
        .map(([name, v]) => ({ name, arrCents: Math.round(v) }))
        .sort((a, b) => b.arrCents - a.arrCents),
      frequencyMix: [...freq.entries()]
        .map(([name, v]) => ({
          name,
          count: v.count,
          arrCents: Math.round(v.arrCents),
        }))
        .sort((a, b) => b.arrCents - a.arrCents),
      remainingVisits: {
        count: Number(remainingVisits.n),
        valueCents: Number(remainingVisits.value),
      },
      revenueByYear: revenueByYear.map((r) => ({
        year: r.year,
        revenueCents: Number(r.revenue),
      })),
    };
  });
}

// ---------- Templates ----------

export async function listTemplates(actor: Actor) {
  return query(actor, null, async (tx) => {
    await ensureDefaultTemplate(tx, actor.organizationId);
    await ensureRegionalTemplates(tx, actor.organizationId);
    await (await import("../staff-agreements")).ensureStaffTemplates(tx, actor.organizationId);
    return tx
      .select()
      .from(agreementTemplates)
      .where(eq(agreementTemplates.organizationId, actor.organizationId))
      .orderBy(
        desc(agreementTemplates.isDefault),
        asc(agreementTemplates.name),
      );
  });
}

export const saveTemplate = defineCommand({
  name: "plans.saveTemplate",
  permission: "settings.manage",
  input: z.object({
    id: z.uuid().optional(),
    name: z.string().trim().min(2).max(80),
    body: z.string().min(20, "Write the agreement").max(50_000),
    isDefault: boolish.default(false),
  }),
  run: async ({ tx, actor }, input) => {
    let id = input.id;
    if (id) {
      const [t] = await tx
        .select()
        .from(agreementTemplates)
        .where(
          and(
            eq(agreementTemplates.id, id),
            eq(agreementTemplates.organizationId, actor.organizationId),
          ),
        );
      if (!t) throw notFound("Template");
      await tx
        .update(agreementTemplates)
        .set({
          name: input.name,
          body: input.body,
          version: t.body === input.body ? t.version : t.version + 1,
          isDefault: input.isDefault || t.isDefault,
        })
        .where(eq(agreementTemplates.id, id));
    } else {
      [{ id }] = await tx
        .insert(agreementTemplates)
        .values({
          organizationId: actor.organizationId,
          name: input.name,
          body: input.body,
          isDefault: input.isDefault,
        })
        .returning({ id: agreementTemplates.id });
    }
    if (input.isDefault)
      await tx
        .update(agreementTemplates)
        .set({ isDefault: false })
        .where(
          and(
            eq(agreementTemplates.organizationId, actor.organizationId),
            sql`${agreementTemplates.id} <> ${id}`,
          ),
        );
    return { id: id! };
  },
});
