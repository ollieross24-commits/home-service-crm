import { describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { payStubs, timeEntries } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createJob, transitionJobStatus } from "@/server/domain/jobs";
import { addTimeEntry, clockIn, clockOut, editTimeEntry, getEmployeeProfile, saveEmployeeProfile, setPayRate, setPay, teamPay, toggleBreak } from "@/server/domain/people";
import { approvePayRun, listPayRuns, createPayRun, getPayRun, markStubPaid, myPayStubs, recordRemittance, remittanceSummary, saveRuleSet, t4Summary, verifyRuleSet, outstandingPayroll } from "@/server/domain/payroll";
import { trialBalance, profitAndLoss } from "@/server/domain/accounting";
import { addMember, businessSlot, createOrgWithOwner, expectDbError } from "../support/factories";

// MADE-UP TEST PARAMETERS — not CRA values. Real values are entered from the T4127 guide and verified in the app.
const FED = {
  federal: { brackets: [{ threshold: 0, rate: 0.1, constant: 0 }], bpa: { max: 1_000_000, min: 1_000_000, reduceFrom: 1e12, reduceTo: 2e12 }, canadaEmploymentAmount: 100_000, lowestRate: 0.1 },
  cpp: { ympe: 6_000_000, yampe: 7_000_000, basicExemption: 350_000, rate: 0.06, baseRate: 0.05, firstAdditionalRate: 0.01, cpp2Rate: 0.04, maxContribution: 339_000, maxCpp2: 40_000 },
  ei: { maxInsurable: 6_000_000, rate: 0.02, maxPremium: 120_000, employerMultiplier: 1.4 },
};
const PE = { provincial: { brackets: [{ threshold: 0, rate: 0.05, constant: 0 }], bpa: 1_000_000, lowestRate: 0.05, reduction: null, vacation: [{ afterYears: 0, bps: 400 }, { afterYears: 8, bps: 600 }] } };

async function setup() {
  const o = await createOrgWithOwner();
  const tech = await addMember(o.actor, "technician", "Cohen Stewart");
  const sales = await addMember(o.actor, "sales", "Ollie Rep");
  return { ...o, tech, sales };
}

async function loadRules(actor: Parameters<typeof saveRuleSet>[0], verify = true) {
  const a = await saveRuleSet(actor, { jurisdiction: "CA", effectiveFrom: "2000-01-01", edition: "TEST ONLY", parameters: FED });
  const b = await saveRuleSet(actor, { jurisdiction: "PE", effectiveFrom: "2000-01-01", edition: "TEST ONLY", parameters: PE });
  if (!a.ok || !b.ok) throw new Error("rule set");
  if (verify) {
    await verifyRuleSet(actor, { id: a.data.id, confirm: true });
    await verifyRuleSet(actor, { id: b.data.id, confirm: true });
  }
}

const iso = (d: string, h: number) => new Date(`${d}T${String(h).padStart(2, "0")}:00:00-04:00`).toISOString();

describe("time clock", () => {
  it("clock in once, breaks are unpaid, clock out", async () => {
    const { tech } = await setup();
    expect((await clockIn(tech.actor, {})).ok).toBe(true);
    expect((await clockIn(tech.actor, {})).ok).toBe(false);
    await toggleBreak(tech.actor, {});
    await toggleBreak(tech.actor, {});
    expect((await clockOut(tech.actor, { note: "done" })).ok).toBe(true);
    expect((await clockOut(tech.actor, {})).ok).toBe(false);
  });

  it("manual entries can't overlap", async () => {
    const { actor, tech } = await setup();
    expect((await addTimeEntry(actor, { userId: tech.user.id, clockInAt: iso("2026-11-02", 8), clockOutAt: iso("2026-11-02", 16), breakMinutes: 30 })).ok).toBe(true);
    expect((await addTimeEntry(actor, { userId: tech.user.id, clockInAt: iso("2026-11-02", 15), clockOutAt: iso("2026-11-02", 18) })).ok).toBe(false);
  });
});

describe("employee profiles", () => {
  it("validates and encrypts the SIN; only sensitive-access roles can read it", async () => {
    const { actor, tech } = await setup();
    expect((await saveEmployeeProfile(tech.actor, { userId: tech.user.id, province: "PE", sin: "123 456 789" })).ok).toBe(false);
    expect((await saveEmployeeProfile(tech.actor, { userId: tech.user.id, province: "PE", sin: "130 692 544" })).ok).toBe(true);
    const own = await getEmployeeProfile(tech.actor, tech.user.id);
    expect(own?.sinLast3).toBe("544");
    expect(own?.sin).toBeNull();
    const asOwner = await getEmployeeProfile(actor, tech.user.id);
    expect(asOwner?.sin).toBe("130692544");
    const [raw] = await systemDb().execute<{ sin_encrypted: string }>(`select sin_encrypted from employee_profiles limit 1` as never);
    expect(raw.sin_encrypted).not.toContain("130692544");
    // a tech can't edit someone else
    expect((await saveEmployeeProfile(tech.actor, { userId: actor.userId!, province: "NS" })).ok).toBe(false);
  });
});

describe("payroll", () => {
  it("hourly + commission earnings use the rate in effect each day; can't backdate a raise", async () => {
    const { actor, tech, sales } = await setup();
    await setPayRate(actor, { userId: tech.user.id, kind: "hourly", amount: "20", effectiveFrom: "2026-01-01" });
    await setPayRate(actor, { userId: tech.user.id, kind: "hourly", amount: "22", effectiveFrom: "2026-11-04" });
    expect((await setPayRate(actor, { userId: tech.user.id, kind: "hourly", amount: "25", effectiveFrom: "2026-10-01" })).ok).toBe(false);
    await setPayRate(actor, { userId: sales.user.id, kind: "commission_percent", amount: "10", effectiveFrom: "2026-01-01" });
    await addTimeEntry(actor, { userId: tech.user.id, clockInAt: iso("2026-11-03", 8), clockOutAt: iso("2026-11-03", 16), breakMinutes: 30 }); // 7.5h @ 20
    await addTimeEntry(actor, { userId: tech.user.id, clockInAt: iso("2026-11-05", 8), clockOutAt: iso("2026-11-05", 12) }); // 4h @ 22
    const c = await createCustomer(actor, { firstName: "Comm" });
    if (!c.ok) throw new Error();
    const j = await createJob(actor, { customerId: c.data.id, items: [{ name: "W", quantity: 1, unitPriceCents: 50000 }], startsAt: businessSlot().toISOString(), salespersonId: sales.user.id });
    if (!j.ok) throw new Error(j.error.message);
    await transitionJobStatus(actor, { id: j.data.id, to: "started" });
    await transitionJobStatus(actor, { id: j.data.id, to: "completed" });

    await loadRules(actor, false);
    const today = new Date().toISOString().slice(0, 10);
    const run = await createPayRun(actor, { periodStart: "2026-11-01", periodEnd: today, payDate: today, frequency: "biweekly" });
    if (!run.ok) throw new Error(run.error.message);
    const pr = await getPayRun(actor, run.data.id);
    const techStub = pr.stubs.find((s) => s.stub.userId === tech.user.id)!;
    expect(techStub.lines.filter((l) => l.kind === "hourly").map((l) => l.amountCents)).toEqual([15000, 8800]);
    expect(techStub.stub.vacationPayCents).toBe(0); // rules not verified yet → no provincial vacation rule
    const salesStub = pr.stubs.find((s) => s.stub.userId === sales.user.id)!;
    expect(salesStub.lines.find((l) => l.kind === "commission")?.amountCents).toBe(5000);
    // unverified rates block approval
    const blocked = await approvePayRun(actor, { id: run.data.id });
    expect(blocked.ok).toBe(false);
    expect((techStub.stub.calculation as { missingRules: string[] }).missingRules.length).toBeGreaterThan(0);
  });

  it("a guaranteed wage tops pay up to hours × the wage, and only when job pay is less; team pay edits all rates at once", async () => {
    const { actor, tech, sales } = await setup();
    const r = await setPay(actor, { userId: tech.user.id, effectiveFrom: "2026-01-01", job_percent: "30", minimum_hourly: "16", commission_percent: "", hourly: "", per_job: "" });
    expect(r.ok).toBe(true);
    expect((await setPay(actor, { userId: tech.user.id, effectiveFrom: "2026-01-01", job_percent: "150" })).ok).toBe(false);
    // Same start date and never paid: a correction, not a new rate.
    await setPay(actor, { userId: tech.user.id, effectiveFrom: "2026-01-01", job_percent: "25", minimum_hourly: "16" });
    const row = (await teamPay(actor, "2026-11-10")).find((x) => x.userId === tech.user.id)!;
    expect(row.rates).toMatchObject({ job_percent: 2500, minimum_hourly: 1600, hourly: null, commission_percent: null });
    expect((await teamPay(sales.actor).catch(() => "denied"))).toBe("denied");

    // Week 1: 10 h and one $200 job → 25% = $50 < 10 × $16 = $160, topped up by $110.
    await addTimeEntry(actor, { userId: tech.user.id, clockInAt: iso("2026-11-02", 8), clockOutAt: iso("2026-11-02", 18) });
    const c = await createCustomer(actor, { firstName: "Floor" });
    if (!c.ok) throw new Error();
    const j = await createJob(actor, { customerId: c.data.id, items: [{ name: "W", quantity: 1, unitPriceCents: 20000 }], startsAt: businessSlot().toISOString(), assigneeIds: [tech.user.id] });
    if (!j.ok) throw new Error(j.error.message);
    await transitionJobStatus(actor, { id: j.data.id, to: "started" });
    await transitionJobStatus(actor, { id: j.data.id, to: "completed" });
    await loadRules(actor, false);
    const today = new Date().toISOString().slice(0, 10);
    const run = await createPayRun(actor, { periodStart: "2026-11-01", periodEnd: today, payDate: today, frequency: "biweekly" });
    if (!run.ok) throw new Error(run.error.message);
    const stub = (await getPayRun(actor, run.data.id)).stubs.find((s) => s.stub.userId === tech.user.id)!;
    const pct = stub.lines.find((l) => l.kind === "job_percent")?.amountCents ?? 0;
    const topup = stub.lines.find((l) => l.kind === "minimum_topup")?.amountCents ?? 0;
    expect(pct + topup).toBe(Math.max(16000, pct));
    if (pct < 16000) expect(topup).toBe(16000 - pct);
  });

  it("full cycle: verified rules → deductions → approve (books, frozen stubs, locked time) → pay → remit → T4", async () => {
    const { actor, tech } = await setup();
    await loadRules(actor);
    await saveEmployeeProfile(actor, { userId: tech.user.id, province: "PE", hireDate: "2020-01-01" });
    await setPayRate(actor, { userId: tech.user.id, kind: "hourly", amount: "25", effectiveFrom: "2026-01-01" });
    await addTimeEntry(actor, { userId: tech.user.id, clockInAt: iso("2026-11-16", 8), clockOutAt: iso("2026-11-16", 18) }); // 10h × 25 = 250
    const run = await createPayRun(actor, { periodStart: "2026-11-15", periodEnd: "2026-11-28", payDate: "2026-12-04", frequency: "biweekly" });
    if (!run.ok) throw new Error(run.error.message);
    let pr = await getPayRun(actor, run.data.id);
    const s = pr.stubs[0].stub;
    expect(s.vacationPayCents).toBe(1000); // 4% of 250
    expect(s.taxableCents).toBe(26000);
    expect(s.cppCents).toBe(Math.min(339000, Math.round(0.06 * (26000 - 350000 / 26))));
    expect(s.eiCents).toBe(520);
    expect(s.federalTaxCents + s.provincialTaxCents).toBe(0); // under the test basic personal amounts
    expect(s.netCents).toBe(26000 - s.cppCents - s.eiCents);

    const ap = await approvePayRun(actor, { id: run.data.id });
    expect(ap.ok).toBe(true);
    // regression: the pay run list's totals come from correlated subqueries
    const listed = (await listPayRuns(actor)).find((r) => r.run.id === run.data.id)!;
    expect(listed.people).toBe(1);
    expect(Number(listed.gross)).toBe(26000);
    expect((await trialBalance(actor)).balanced).toBe(true);
    const pl = await profitAndLoss(actor, "2026-01-01", "2027-01-01");
    expect(pl.crewCompensationCents).toBe(26000 + s.employerCppCents + s.employerEiCents);
    // frozen and locked
    await expectDbError(systemDb().update(payStubs).set({ netCents: 1 }).where(eq(payStubs.id, s.id)), /cannot be changed/);
    const [entry] = await systemDb().select().from(timeEntries).where(eq(timeEntries.userId, tech.user.id));
    expect(entry.lockedByPayRunId).toBe(run.data.id);
    expect((await editTimeEntry(actor, { id: entry.id, userId: tech.user.id, clockInAt: iso("2026-11-16", 8), clockOutAt: iso("2026-11-16", 20) })).ok).toBe(false);

    expect((await outstandingPayroll(actor))?.totalCents).toBe(s.netCents);
    await markStubPaid(actor, { stubId: s.id, method: "etransfer", reference: "ET-9", paidOn: "2026-12-04" });
    pr = await getPayRun(actor, run.data.id);
    expect(pr.run.status).toBe("paid");
    expect((await outstandingPayroll(actor))?.totalCents).toBe(0);

    const rem = await remittanceSummary(actor, 2026);
    expect(rem[0]).toMatchObject({ period: "2026-12", dueDate: "2027-01-15" });
    expect(rem[0].owedCents).toBe(s.cppCents * 2 + s.eiCents + Math.round(s.eiCents * 1.4));
    expect((await recordRemittance(actor, { period: "2026-12", amountCents: rem[0].owedCents, remittedOn: "2027-01-10" })).ok).toBe(true);
    expect((await trialBalance(actor)).balanced).toBe(true);
    const t4 = await t4Summary(actor, 2026);
    expect(t4[0]).toMatchObject({ name: "Cohen Stewart", box14: 26000, box16: s.cppCents, box18: s.eiCents });
    const mine = await myPayStubs(tech.actor);
    expect(mine).toHaveLength(1);
  });

  it("year-to-date CPP carries into the next run and stops at the maximum", async () => {
    const { actor, tech } = await setup();
    await loadRules(actor);
    await setPayRate(actor, { userId: tech.user.id, kind: "per_job", amount: "0", effectiveFrom: "2026-01-01" });
    // Two runs with big adjustments
    const r1 = await createPayRun(actor, { periodStart: "2026-01-01", periodEnd: "2026-06-30", payDate: "2026-07-03", frequency: "monthly" });
    if (!r1.ok) throw new Error();
    const { addAdjustment } = await import("@/server/domain/payroll");
    await addAdjustment(actor, { payRunId: r1.data.id, userId: tech.user.id, description: "Season bonus", amount: "60000", taxable: true });
    await approvePayRun(actor, { id: r1.data.id });
    const r2 = await createPayRun(actor, { periodStart: "2026-07-01", periodEnd: "2026-07-31", payDate: "2026-08-01", frequency: "monthly" });
    if (!r2.ok) throw new Error();
    await addAdjustment(actor, { payRunId: r2.data.id, userId: tech.user.id, description: "Bonus", amount: "20000", taxable: true });
    const pr = await getPayRun(actor, r2.data.id);
    const s = pr.stubs[0].stub;
    const first = (await getPayRun(actor, r1.data.id)).stubs[0].stub;
    expect(first.cppCents + s.cppCents).toBeLessThanOrEqual(339000);
    expect(s.cpp2Cents).toBeGreaterThan(0);
    expect(first.eiCents + s.eiCents).toBe(120000);
  });
});
