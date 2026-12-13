import { describe, expect, it } from "vitest";
import { addDays, format, parseISO } from "date-fns";
import { eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { agreements, invoices, jobs, servicePlanVisits } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { transitionJobStatus } from "@/server/domain/jobs";
import {
  activatePlanOffline,
  cancelPlan,
  createPlan,
  generateDueVisitJobs,
  getPlan,
  getPublicPlan,
  planAnalytics,
  preparePlanForSignature,
  processRenewals,
  signPlan,
} from "@/server/domain/plans";
import { processEvents } from "@/server/events/processor";
import { profitAndLoss, trialBalance } from "@/server/domain/accounting";
import { createOrgWithOwner, expectDbError } from "../support/factories";

const SIG = "data:image/png;base64,iVBORw0KGgo=";
const start = format(addDays(new Date(), 5), "yyyy-MM-dd");

async function setup(over: Record<string, unknown> = {}) {
  const o = await createOrgWithOwner();
  const c = await createCustomer(o.actor, { firstName: "Plan", lastName: "Holder", email: "ph@example.com", address: { line1: "9 Harbour Rd", city: "Charlottetown" } });
  if (!c.ok) throw new Error();
  const p = await createPlan(o.actor, {
    customerId: c.data.id,
    name: "Spring & fall windows",
    frequency: "twice_per_year",
    startDate: start,
    termMonths: 12,
    discountPercent: 10,
    items: [
      { name: "Window cleaning", quantity: 1, unitPriceCents: 25000, taxRateBps: 1500, durationMinutes: 120 },
      { name: "Screen wash", quantity: 1, unitPriceCents: 5000, taxRateBps: 1500, durationMinutes: 30 },
    ],
    ...over,
  } as never);
  if (!p.ok) throw new Error(p.error.message);
  return { ...o, customerId: c.data.id, planId: p.data.id };
}

async function signOnline(actor: Parameters<typeof getPlan>[0], planId: string) {
  const prep = await preparePlanForSignature(actor, { id: planId, templateId: null });
  if (!prep.ok) throw new Error(prep.error.message);
  const token = prep.data.url.split("/").pop()!;
  return { token, res: await signPlan({ token, signerName: "Plan Holder", signatureImage: SIG, agree: true }, { ip: "203.0.113.9", userAgent: "test" }) };
}

describe("service plans", () => {
  it("prices the plan, renders and signs the agreement, then creates the visits", async () => {
    const { actor, planId } = await setup();
    let p = await getPlan(actor, planId);
    expect(p.plan.visitsPerTerm).toBe(2);
    expect(p.plan.perVisitSubtotalCents).toBe(27000); // 300 - 10%
    expect(p.plan.contractValueCents).toBe(54000);
    expect(p.annualCents).toBe(54000);
    expect(await getPublicPlan(p.plan.publicToken)).toBeNull(); // drafts aren't public

    const { token } = await signOnline(actor, planId);
    const pub = await getPublicPlan(token);
    expect(pub?.agreement?.status).toBe("signed");
    expect(pub?.agreement?.renderedBody).toContain("Plan Holder");
    expect(pub?.agreement?.renderedBody).toContain("$270.00 plus applicable tax");
    expect(pub?.agreement?.renderedBody).not.toContain("{{");
    p = await getPlan(actor, planId);
    expect(p.plan.status).toBe("active");
    expect(p.visits.map((v) => v.visit.dueOn)).toEqual([start, format(addDays(parseISO(start), 0), "yyyy-MM-dd").replace(/^(\d{4})-(\d{2})/, (_, y, m) => { const mm = Number(m) + 6; return mm > 12 ? `${Number(y) + 1}-${String(mm - 12).padStart(2, "0")}` : `${y}-${String(mm).padStart(2, "0")}`; })]);
    // signing again is harmless
    const again = await signPlan({ token, signerName: "Plan Holder", signatureImage: SIG, agree: true }, { ip: null, userAgent: null });
    expect(again.alreadyActive).toBe(true);
    // the signed text can't be altered
    const [agr] = await systemDb().select().from(agreements).where(eq(agreements.planId, planId));
    await expectDbError(systemDb().update(agreements).set({ renderedBody: "changed" }).where(eq(agreements.id, agr.id)), /cannot be changed/);
  });

  it("books every visit's job before signing, and generating later adds none", async () => {
    const { actor, planId, organizationId } = await setup();
    const prep = await preparePlanForSignature(actor, { id: planId, templateId: null });
    if (!prep.ok) throw new Error(prep.error.message);
    let planJobs = await systemDb().select().from(jobs).where(sql`${jobs.servicePlanVisitId} is not null`);
    expect(planJobs).toHaveLength(2);
    expect(planJobs.every((j) => j.status === "scheduled" && j.startsAt)).toBe(true);
    expect(planJobs[0].subtotalCents - planJobs[0].discountCents).toBe(27000);
    const body = (await getPublicPlan(prep.data.url.split("/").pop()!))!.agreement!.renderedBody;
    expect(body).toContain("Visit 1 of 2");
    expect(body).toContain("Visit 2 of 2");
    expect(body.match(/\$270\.00 plus applicable tax/g)!.length).toBeGreaterThanOrEqual(3);
    // preparing again, signing and generating all leave the same two jobs
    await signOnline(actor, planId);
    expect(await generateDueVisitJobs(organizationId, { today: format(new Date(), "yyyy-MM-dd") })).toBe(0);
    expect(await generateDueVisitJobs(organizationId, { today: format(addDays(new Date(), 400), "yyyy-MM-dd") })).toBe(0);
    planJobs = await systemDb().select().from(jobs).where(sql`${jobs.servicePlanVisitId} is not null`);
    expect(planJobs).toHaveLength(2);
  });

  it("completing a visit marks it done and invoices it (per-visit billing)", async () => {
    const { actor, planId, organizationId } = await setup();
    await signOnline(actor, planId);
    await generateDueVisitJobs(organizationId, { today: format(new Date(), "yyyy-MM-dd") });
    const [job] = await systemDb().select().from(jobs).where(sql`${jobs.servicePlanVisitId} is not null`).orderBy(jobs.number);
    await systemDb().update(jobs).set({ status: "scheduled", startsAt: new Date(), endsAt: new Date(Date.now() + 3600_000) }).where(eq(jobs.id, job.id));
    await transitionJobStatus(actor, { id: job.id, to: "started" });
    await transitionJobStatus(actor, { id: job.id, to: "completed" });
    await processEvents();
    await processEvents();
    const p = await getPlan(actor, planId);
    expect(p.visits[0].visit.status).toBe("completed");
    const invs = await systemDb().select().from(invoices).where(eq(invoices.jobId, job.id));
    expect(invs).toHaveLength(1);
    expect(invs[0].status).toBe("open");
    expect(invs[0].totalCents).toBe(31050); // 270 + 15%
    const pl = await profitAndLoss(actor, "2000-01-01", "2999-01-01");
    expect(pl.revenueCents).toBe(27000);
    expect((await trialBalance(actor)).balanced).toBe(true);
  });

  it("cancelling stops future visits and cancels their unscheduled jobs", async () => {
    const { actor, planId, organizationId } = await setup();
    await signOnline(actor, planId);
    const res = await cancelPlan(actor, { id: planId, reason: "Moving away" });
    expect(res.ok && res.data.cancelledJobs).toBe(2);
    const p = await getPlan(actor, planId);
    expect(p.plan.status).toBe("cancelled");
    expect(p.visits.every((v) => v.visit.status === "cancelled")).toBe(true);
    expect(await generateDueVisitJobs(organizationId, { today: format(addDays(new Date(), 400), "yyyy-MM-dd") })).toBe(0);
  });

  it("reminds before renewal once, then auto-renews into exactly one new term", async () => {
    const { actor, planId, organizationId } = await setup();
    await signOnline(actor, planId);
    const p0 = (await getPlan(actor, planId)).plan;
    const before = format(addDays(parseISO(p0.endDate), -10), "yyyy-MM-dd");
    expect((await processRenewals(organizationId, { today: before })).reminded).toBe(1);
    expect((await processRenewals(organizationId, { today: before })).reminded).toBe(0);
    const r = await processRenewals(organizationId, { today: p0.endDate });
    expect(r.renewed).toBe(1);
    expect((await processRenewals(organizationId, { today: p0.endDate })).renewed).toBe(0);
    const old = await getPlan(actor, planId);
    expect(old.plan.status).toBe("renewed");
    const next = await getPlan(actor, old.plan.renewedToId!);
    expect(next.plan.status).toBe("active");
    expect(next.plan.startDate).toBe(p0.endDate);
    expect(next.visits).toHaveLength(2);
    expect(next.items).toHaveLength(2);
  });

  it("plans that don't auto-renew expire", async () => {
    const { actor, planId, organizationId } = await setup({ autoRenew: false });
    await signOnline(actor, planId);
    const p0 = (await getPlan(actor, planId)).plan;
    expect((await processRenewals(organizationId, { today: p0.endDate })).expired).toBe(1);
    expect((await getPlan(actor, planId)).plan.status).toBe("expired");
  });

  it("up-front billing issues one invoice for the whole term on signing (signed on paper)", async () => {
    const { actor, planId } = await setup({ billing: "upfront" });
    const res = await activatePlanOffline(actor, { id: planId, confirm: true });
    expect(res.ok).toBe(true);
    const p = await getPlan(actor, planId);
    expect(p.agreements[0].agreement.signedOffline).toBe(true);
    const invs = await systemDb().select().from(invoices).where(eq(invoices.customerId, p.customer.id));
    expect(invs).toHaveLength(1);
    expect(invs[0].subtotalCents - invs[0].discountCents).toBe(54000);
    expect(invs[0].status).toBe("open");
  });

  it("analytics: ARR, renewals in 60 days, mixes and remaining visits", async () => {
    const { actor, planId } = await setup({ startDate: format(addDays(new Date(), -320), "yyyy-MM-dd") });
    await activatePlanOffline(actor, { id: planId, confirm: true });
    const a = await planAnalytics(actor, format(new Date(), "yyyy-MM-dd"));
    expect(a.activeCount).toBe(1);
    expect(a.arrCents).toBe(54000);
    expect(a.renewals60).toHaveLength(1);
    expect(a.frequencyMix[0]).toMatchObject({ name: "Twice a year", count: 1 });
    expect(a.serviceMix.map((s) => s.name)).toEqual(["Window cleaning", "Screen wash"]);
    expect(a.serviceMix.reduce((s, x) => s + x.arrCents, 0)).toBe(54000);
    expect(a.remainingVisits.count).toBe(2);
    expect(a.history.at(-1)?.arrCents).toBe(54000);
    const visits = await systemDb().select().from(servicePlanVisits);
    expect(visits).toHaveLength(2);
  });

  it("custom frequency requires an interval", async () => {
    const o = await createOrgWithOwner();
    const c = await createCustomer(o.actor, { firstName: "X" });
    if (!c.ok) throw new Error();
    const bad = await createPlan(o.actor, { customerId: c.data.id, name: "Odd", frequency: "custom", startDate: start, items: [{ name: "A", quantity: 1, unitPriceCents: 100 }] } as never);
    expect(bad.ok).toBe(false);
    const good = await createPlan(o.actor, { customerId: c.data.id, name: "Odd", frequency: "custom", customEvery: 6, customUnit: "weeks", startDate: start, termMonths: 6, items: [{ name: "A", quantity: 1, unitPriceCents: 100 }] } as never);
    expect(good.ok).toBe(true);
  });
});

describe("starting a plan without an agreement", () => {
  it("activates with no signed agreement and sends the customer nothing", async () => {
    const { actor, planId, organizationId } = await setup();
    await preparePlanForSignature(actor, { id: planId, templateId: null });
    const { startPlanWithoutAgreement } = await import("@/server/domain/plans");
    const res = await startPlanWithoutAgreement(actor, { id: planId, confirm: true });
    expect(res.ok).toBe(true);
    const p = await getPlan(actor, planId);
    expect(p.plan.status).toBe("active");
    expect(p.agreements.every((a) => a.agreement.status !== "signed")).toBe(true);
    await processEvents();
    const sent = await systemDb().execute<{ n: number }>(sql`select (select count(*) from outbound_emails where organization_id = ${organizationId}) + (select count(*) from messages where organization_id = ${organizationId} and direction = 'outbound') as n`);
    expect(Number(sent[0].n)).toBe(0);
  });
});
