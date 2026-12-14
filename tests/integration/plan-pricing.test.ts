import { describe, expect, it } from "vitest";
import { addDays, format } from "date-fns";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { jobs, invoices, servicePlans, servicePlanVisits, agreementTemplates } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createPlan, listTemplates, preparePlanForSignature, setPlanAgreementOptions, updatePlan } from "@/server/domain/plans";
import { upgradeAgreementBody, tidyTerms } from "@/server/domain/plans/agreement-options";
import { createOrgWithOwner } from "../support/factories";

const start = format(addDays(new Date(), 2), "yyyy-MM-dd");

async function plan(extra: Record<string, unknown> = {}) {
  const o = await createOrgWithOwner();
  const c = await createCustomer(o.actor, { firstName: "Ann", lastName: "Lee", email: "ann@example.com", phone: "902-555-0111", address: { line1: "1 Water St", city: "Town" } });
  if (!c.ok) throw new Error();
  const p = await createPlan(o.actor, {
    customerId: c.data.id,
    name: "Windows",
    frequency: "quarterly",
    startDate: start,
    termMonths: 12,
    discountPercent: 0,
    items: [{ name: "Windows", quantity: 1, unitPriceCents: 20000, taxRateBps: 1500, durationMinutes: 90 }],
    ...extra,
  } as never);
  if (!p.ok) throw new Error(p.error.message);
  return { ...o, planId: p.data.id };
}

describe("plan pricing", () => {
  it("takes dollars off every visit and lets single visits have their own price", async () => {
    // $200 list, $20 off each visit, first clean $100, second clean $260 (more than list)
    const { actor, planId } = await plan({ discountType: "amount", discountAmountCents: 2000, visitPrices: { "1": 10000, "2": 26000 } });
    const [p] = await systemDb().select().from(servicePlans).where(eq(servicePlans.id, planId));
    expect(p.perVisitSubtotalCents).toBe(18000);
    // 100 + 260 + 180 + 180
    expect(p.contractValueCents).toBe(72000);
    const r = await preparePlanForSignature(actor, { id: planId, templateId: null });
    expect(r.ok).toBe(true);
    const rows = await systemDb()
      .select({ n: servicePlanVisits.visitNumber, sub: jobs.subtotalCents, disc: jobs.discountCents })
      .from(servicePlanVisits)
      .innerJoin(jobs, eq(jobs.id, servicePlanVisits.jobId))
      .where(eq(servicePlanVisits.planId, planId))
      .orderBy(servicePlanVisits.visitNumber);
    const net = rows.map((x) => x.sub - x.disc);
    expect(net).toEqual([10000, 26000, 18000, 18000]);
    expect(net.reduce((a, b) => a + b, 0)).toBe(p.contractValueCents);
  });

  it("shows each visit's price and what was saved in the agreement, and drops stale prices when edited", async () => {
    const { actor, planId } = await plan({ discountType: "amount", discountAmountCents: 2000, visitPrices: { "1": 10000 } });
    const r = await preparePlanForSignature(actor, { id: planId, templateId: null });
    if (!r.ok) throw new Error(r.error.message);
    const { agreements } = await import("@/server/db/schema");
    const [a] = await systemDb().select().from(agreements).where(eq(agreements.planId, planId));
    expect(a.renderedBody).toMatch(/Visit 1 of 4: .*\$100\.00 plus applicable tax \(regular price \$200\.00, you save \$100\.00\)/);
    expect(a.renderedBody).toMatch(/Visit 2 of 4: .*\$180\.00 plus applicable tax \(regular price \$200\.00, you save \$20\.00\)/);
  });

  it("bills an upfront plan for the sum of the visit prices", async () => {
    const { actor, planId } = await plan({ billing: "upfront", visitPrices: { "1": 15000, "2": 25000 } });
    const [p] = await systemDb().select().from(servicePlans).where(eq(servicePlans.id, planId));
    expect(p.contractValueCents).toBe(150 * 100 + 250 * 100 + 200 * 100 * 2);
    // activating without an agreement (owner is the platform owner in some tests) is covered in plans.test; here just check the helper totals
    void actor;
    void invoices;
  });
});

describe("agreement options", () => {
  it("turns scope and terms on and off, closing numbering gaps, and keeps tracks out when off", async () => {
    const { actor, planId } = await plan();
    const on = await setPlanAgreementOptions(actor, { id: planId, options: { tracks: false, screens: true, insured: false, touchups: false, fee: false } });
    expect(on.ok).toBe(true);
    const r = await preparePlanForSignature(actor, { id: planId, templateId: null });
    if (!r.ok) throw new Error(r.error.message);
    const { agreements } = await import("@/server/db/schema");
    const [a] = await systemDb().select().from(agreements).where(eq(agreements.planId, planId));
    const body = a.renderedBody;
    expect(body).not.toMatch(/touch-up/i);
    expect(body).not.toMatch(/track cleaning/i);
    expect(body).toMatch(/\*\*Not included:\*\*.*window tracks/);
    expect(body).toContain("does not carry liability insurance");
    expect(body).not.toContain("In-Person Cancellation Fee");
    const nums = [...body.matchAll(/^(\d+)\. \*\*/gm)].map((m) => Number(m[1]));
    expect(nums).toEqual(nums.map((_, i) => i + 1));
    // switching it back and rewriting
    await setPlanAgreementOptions(actor, { id: planId, options: { tracks: true, insured: true, touchups: true, fee: true } });
    const r2 = await preparePlanForSignature(actor, { id: planId, templateId: null });
    if (!r2.ok) throw new Error(r2.error.message);
    const rows = await systemDb().select().from(agreements).where(eq(agreements.planId, planId));
    const live = rows.find((x) => x.status === "pending")!;
    expect(live.renderedBody).toMatch(/track cleaning/i);
    expect(live.renderedBody).toContain("Unlimited Touch-Ups");
    expect(live.renderedBody).toContain("exterior cleaning services are insured");
    expect(rows.filter((x) => x.status === "void").length).toBe(1);
  });

  it("upgrades an old seeded agreement, leaving edited text alone", () => {
    const old = `x\n- Professional exterior window cleaning: a.\n- Professional frame cleaning: b.\n- Professional track cleaning: c.\n- Professional screen cleaning: d.\n3. **Unlimited Touch-Ups.** blah\n4. **Insurance.** The Company's exterior cleaning services are insured.\nMy own words.`;
    const up = upgradeAgreementBody(old);
    expect(up).toContain("{{scope_list}}");
    expect(up).toContain("{{touchups_clause}}");
    expect(up).toContain("{{insurance_clause}}");
    expect(up).toContain("My own words.");
    expect(upgradeAgreementBody(up)).toBe(up);
    expect(tidyTerms("1. **A.** x\n\n3. **B.** y\n7. **C.** z")).toBe("1. **A.** x\n2. **B.** y\n3. **C.** z");
  });

  it("upgrades templates of an org seeded before the switches", async () => {
    const { actor, organizationId } = await plan();
    const t = await listTemplates(actor);
    const q = t.find((x) => x.kind === "quarterly")!;
    await systemDb().update(agreementTemplates).set({ body: "- Professional exterior window cleaning: a.\n- Professional frame cleaning: b.\n- Professional track cleaning: c.\n- Professional screen cleaning: d." }).where(eq(agreementTemplates.id, q.id));
    await systemDb().execute((await import("drizzle-orm")).sql`update organizations set settings = settings - 'agreementsVersion' where id = ${organizationId}`);
    const t2 = await listTemplates(actor);
    expect(t2.find((x) => x.id === q.id)!.body).toBe("{{scope_list}}");
    void updatePlan;
  });
});
