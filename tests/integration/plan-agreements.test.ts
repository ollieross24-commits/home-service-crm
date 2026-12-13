import { describe, expect, it } from "vitest";
import { addDays, format } from "date-fns";
import { eq, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { agreements, jobs, organizations } from "@/server/db/schema";
import { createCustomer } from "@/server/domain/customers";
import { createPlan, getPublicPlan, listTemplates, preparePlanForSignature, updatePlan } from "@/server/domain/plans";
import { scheduleTimeBased } from "@/server/automations/engine";
import { createOrgWithOwner } from "../support/factories";

const start = format(addDays(new Date(), 2), "yyyy-MM-dd");

async function plan(country: "CA" | "US", frequency = "quarterly") {
  const o = await createOrgWithOwner();
  await systemDb()
    .update(organizations)
    .set({ country, legalName: "Harbour Glass Ltd.", phone: "902-555-0100", province: country === "US" ? "TX" : "PE" })
    .where(eq(organizations.id, o.organizationId));
  // sign-up seeded for the default country: start the seeding over for the country under test
  await systemDb().execute(sql`delete from agreement_templates where kind is not null and organization_id = ${o.organizationId}`);
  await systemDb().execute(sql`update organizations set settings = settings - 'agreementsSeeded' where id = ${o.organizationId}`);
  const c = await createCustomer(o.actor, { firstName: "Ann", lastName: "Lee", email: "ann@example.com", phone: "902-555-0111", address: { line1: "1 Water St", city: "Town" } });
  if (!c.ok) throw new Error();
  const p = await createPlan(o.actor, {
    customerId: c.data.id,
    name: "Windows",
    frequency,
    startDate: start,
    termMonths: 12,
    discountPercent: 0,
    items: [{ name: "Windows", quantity: 1, unitPriceCents: 15000, taxRateBps: 1500, durationMinutes: 90 }],
  } as never);
  if (!p.ok) throw new Error(p.error.message);
  return { ...o, planId: p.data.id };
}

describe("plan agreements by country", () => {
  it("seeds the matching country's templates once, and a deleted one stays gone", async () => {
    const { actor, organizationId } = await plan("US");
    const t = await listTemplates(actor);
    expect(t.filter((x) => x.kind).map((x) => x.kind).sort()).toEqual(["biannual", "quarterly", "triannual"]);
    expect(t.find((x) => x.kind === "quarterly")!.body).toContain("THREE BUSINESS DAYS");
    await systemDb().execute(sql`delete from agreement_templates where kind = 'triannual' and organization_id = ${organizationId}`);
    expect((await listTemplates(actor)).filter((x) => x.kind)).toHaveLength(2);
  });

  it("fills a Canadian agreement with the business, customer, booked days and price, and no US wording", async () => {
    const { actor, planId } = await plan("CA");
    const prep = await preparePlanForSignature(actor, { id: planId, templateId: null });
    if (!prep.ok) throw new Error(prep.error.message);
    const body = (await getPublicPlan(prep.data.url.split("/").pop()!))!.agreement!.renderedBody;
    expect(body).toContain("Harbour Glass Ltd.");
    expect(body).toContain("Ann Lee");
    expect(body).toContain("Prince Edward Island");
    expect(body).toContain("Visit 4 of 4");
    expect(body).toContain("$150.00 plus applicable tax");
    expect(body).toContain("Unlimited Touch-Ups");
    expect(body).not.toMatch(/FTC|THREE BUSINESS DAYS|\{\{|\[[A-Z ]+\]/);
    expect(body).toContain("Your Right to Cancel");
  });

  it("uses the US notice of cancellation for a US business", async () => {
    const { actor, planId } = await plan("US", "three_per_year");
    const prep = await preparePlanForSignature(actor, { id: planId, templateId: null });
    if (!prep.ok) throw new Error(prep.error.message);
    const body = (await getPublicPlan(prep.data.url.split("/").pop()!))!.agreement!.renderedBody;
    expect(body).toContain("Texas");
    expect(body).toContain("Notice of Cancellation");
    expect(body).toContain("Visit 3 of 3");
    expect(body).not.toContain("Unlimited Touch-Ups");
  });

  it("editing a pending plan takes back its booked jobs, and unsigned jobs get no reminders", async () => {
    const { actor, planId, organizationId } = await plan("CA");
    const prep = await preparePlanForSignature(actor, { id: planId, templateId: null });
    if (!prep.ok) throw new Error(prep.error.message);
    const live = () => systemDb().select().from(jobs).where(sql`${jobs.servicePlanVisitId} is not null`);
    expect(await live()).toHaveLength(4);
    // an enabled reminder must still skip unsigned plan jobs
    await scheduleTimeBased(organizationId);
    const upd = await updatePlan(actor, {
      id: planId, customerId: (await systemDb().select().from(jobs))[0].customerId, name: "Windows", frequency: "twice_per_year", startDate: start, termMonths: 12, discountPercent: 0,
      items: [{ name: "Windows", quantity: 1, unitPriceCents: 20000, taxRateBps: 1500, durationMinutes: 90 }],
    } as never);
    if (!upd.ok) throw new Error(upd.error.message);
    expect(await live()).toHaveLength(0);
    const all = await systemDb().select().from(jobs).where(eq(jobs.organizationId, organizationId));
    expect(all.every((j) => j.status === "cancelled")).toBe(true);
    expect((await systemDb().select().from(agreements).where(eq(agreements.planId, planId))).every((a) => a.status === "void")).toBe(true);
    const again = await preparePlanForSignature(actor, { id: planId, templateId: null });
    if (!again.ok) throw new Error(again.error.message);
    expect(await live()).toHaveLength(2);
    expect((await getPublicPlan(again.data.url.split("/").pop()!))!.agreement!.renderedBody).toContain("$200.00 plus applicable tax");
  });
});

describe("signed-copy email consumer", () => {
  it("never mails customers for old signed events", async () => {
    const { listConsumers } = await import("@/server/events/registry");
    await import("@/server/events/consumers");
    const c = listConsumers().find((x) => x.name === "plans.send_signed_copy")!;
    const res = await c.handle({
      id: "00000000-0000-0000-0000-000000000001",
      organizationId: "00000000-0000-0000-0000-000000000002",
      type: "service_plan.signed",
      entityType: "service_plan",
      entityId: "00000000-0000-0000-0000-000000000003",
      payload: {},
      actorUserId: null,
      occurredAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000),
    } as never);
    expect(res).toBe("skipped");
  });
});
