import "server-only";
import { randomBytes } from "node:crypto";
import { and, eq, inArray, sql } from "drizzle-orm";
import { systemDb, withSystemTenant } from "@/server/db/client";
import {
  addresses,
  canvassPins,
  canvassStatuses,
  customers,
  employeeProfiles,
  estimates,
  expenseCategories,
  expenses,
  invoices,
  jobAssignments,
  jobItems,
  jobs,
  leadStages,
  leads,
  memberships,
  organizations,
  payRates,
  payments,
  payrollRuleSets,
  roles,
  servicePlans,
  timeEntries,
  user,
} from "@/server/db/schema";
import { normalizePhone } from "@/lib/phone";
import { setupOrganization } from "../organizations";
import { ensureStatuses } from "../canvassing";

/**
 * A fully loaded demo business for the platform owner to look around in: a team, 150 customers on the map,
 * fourteen months of jobs and sales that grow through the seasons, invoices (most paid, some overdue), leads at
 * every stage, estimates, service plans, expenses and door-knocking pins. Every name, phone and email is made up
 * (emails use example.com; phones use the 555-01xx range). The business is free (exempt) and nobody in it can
 * sign in except the owner who made it.
 */

const FIRST = ["Liam", "Olivia", "Noah", "Emma", "Jack", "Charlotte", "Lucas", "Amelia", "Benjamin", "Ava", "Owen", "Sophie", "Ethan", "Chloe", "Logan", "Grace", "Mason", "Lily", "Henry", "Ella", "Carter", "Hannah", "Wyatt", "Zoe", "Nathan", "Abigail", "Leo", "Maya", "Isaac", "Claire"];
const LAST = ["MacDonald", "Gallant", "Arsenault", "Campbell", "MacLean", "Doucette", "Murphy", "Profitt", "MacKinnon", "Gaudet", "Bernard", "Clark", "Ramsay", "Matheson", "Coady", "McInnis", "Peters", "Doiron", "Walsh", "Hughes", "Sullivan", "Larter", "Stewart", "Morrison"];
const STREETS = ["Queen St", "Grafton St", "University Ave", "Kent St", "Euston St", "Brackley Point Rd", "Mount Edward Rd", "Pond St", "Spring Park Rd", "Kirkwood Dr", "North River Rd", "Belvedere Ave", "Malpeque Rd", "Lower Malpeque Rd", "Maypoint Rd", "Beach Grove Rd"];
const SERVICES = [
  { name: "House wash", cents: 34900 },
  { name: "Window cleaning", cents: 22900 },
  { name: "Gutter cleaning", cents: 18900 },
  { name: "Roof soft wash", cents: 59900 },
  { name: "Driveway cleaning", cents: 17900 },
  { name: "Deck & fence wash", cents: 24900 },
];
const VENDORS = [
  { vendor: "Irving Oil", min: 6000, max: 14000 },
  { vendor: "Home Depot", min: 3000, max: 40000 },
  { vendor: "Kent Building Supplies", min: 2000, max: 25000 },
  { vendor: "Google Ads", min: 15000, max: 45000 },
  { vendor: "Canadian Tire", min: 2500, max: 18000 },
  { vendor: "Pressure Washer Parts Co.", min: 5000, max: 60000 },
];

/** Same data every time for the same seed, so screenshots and walkthroughs match. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const token = () => randomBytes(16).toString("hex");
const day = (d: Date) => d.toISOString().slice(0, 10);

export async function createDemoBusiness(ownerUserId: string) {
  const r = rng(20261204);
  const pick = <T,>(a: readonly T[]) => a[Math.floor(r() * a.length)];
  const between = (a: number, b: number) => Math.round(a + r() * (b - a));

  const { organizationId: org } = await setupOrganization(
    ownerUserId,
    {
      name: "Demo · Harbour Exterior Cleaning",
      province: "PE",
      country: "CA",
      timezone: "America/Halifax",
      city: "Charlottetown",
      addressLine1: "100 Demo Way",
      postalCode: "C1A 1A1",
      phone: "(902) 555-0100",
      email: "office@example.com",
      industries: ["exterior_cleaning"],
    } as never,
    { additional: true },
  );
  const db = systemDb();
  await db
    .update(organizations)
    .set({ settings: sql`${organizations.settings} || ${JSON.stringify({
      demo: true,
      monthlyRevenueGoalCents: 3_000_000,
      // An example growth plan, so the forecast shows how planned hires move it.
      forecastPlan: { closedMonths: [], changes: [{ id: "demo-hire", month: (() => { const d = new Date(); d.setMonth(d.getMonth() + 4, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; })(), kind: "tech", label: "Hire a 4th tech", effect: 0.3 }] },
    })}::jsonb`, billingStatus: "exempt", trialEndsAt: null })
    .where(eq(organizations.id, org));

  await withSystemTenant({ organizationId: org, userId: ownerUserId }, async (tx) => {
    const now = new Date();
    // ---- Team: made-up people who can't sign in (no password), so they show on jobs and leaderboards.
    const roleRows = await tx.select({ id: roles.id, key: roles.key }).from(roles).where(eq(roles.organizationId, org));
    const roleId = (k: string) => roleRows.find((x) => x.key === k)!.id;
    const crew = [
      { name: "Keegan Lavoie", role: "technician", title: "Crew lead" },
      { name: "Mia Chaisson", role: "technician", title: "Technician" },
      { name: "Dylan Reid", role: "technician", title: "Technician" },
      { name: "Sara Poirier", role: "sales", title: "Sales rep" },
      { name: "Jordan Hall", role: "office", title: "Office manager" },
    ];
    const tag = org.slice(0, 8);
    const people = await tx
      .insert(user)
      .values(crew.map((c) => ({ name: c.name, email: `demo-${tag}-${c.name.split(" ")[0].toLowerCase()}@example.com`, emailVerified: true })))
      .returning({ id: user.id, name: user.name });
    await tx.insert(memberships).values(people.map((p, i) => ({ organizationId: org, userId: p.id, roleId: roleId(crew[i].role) ?? roleId("technician"), status: "active" as const, title: crew[i].title })));
    const techs = people.slice(0, 3);
    const rep = people[3];

    // ---- Payroll: profiles, pay rates and ten weeks of clock-ins, so a pay run can be tried end to end.
    const hired = day(new Date(now.getFullYear() - 1, 3, 1));
    await tx.insert(employeeProfiles).values(people.map((p, i) => ({ organizationId: org, userId: p.id, employeeNumber: String(101 + i), province: "PE", hireDate: hired })) as never);
    const rates: { userId: string; kind: "hourly" | "per_job" | "job_percent" | "commission_percent"; amount: number }[] = [
      { userId: people[0].id, kind: "hourly", amount: 2400 },
      { userId: people[1].id, kind: "hourly", amount: 2000 },
      { userId: people[2].id, kind: "hourly", amount: 1900 },
      { userId: rep.id, kind: "hourly", amount: 1700 },
      { userId: rep.id, kind: "commission_percent", amount: 800 },
      { userId: people[4].id, kind: "hourly", amount: 2300 },
    ];
    await tx.insert(payRates).values(rates.map((x) => ({ organizationId: org, ...x, effectiveFrom: hired, createdBy: ownerUserId })) as never);
    const shifts: (typeof timeEntries.$inferInsert)[] = [];
    for (let d = 70; d >= 1; d--) {
      const date = new Date(now.getFullYear(), now.getMonth(), now.getDate() - d);
      const dow = date.getDay();
      if (dow === 0) continue;
      people.forEach((p, i) => {
        // Office works weekdays; the crew and rep work most weekdays and some Saturdays.
        if (dow === 6 && (i === 4 || r() < 0.6)) return;
        if (i !== 4 && r() < 0.08) return;
        // About 7:00–8:45 in the morning, Atlantic time.
        const start = new Date(Date.UTC(date.getFullYear(), date.getMonth(), date.getDate(), 11 + between(0, 1), pick([0, 15, 30])));
        const hours = i === 3 ? between(5, 7) : between(7, 9);
        const end = new Date(start.getTime() + hours * 3600_000 + pick([0, 15, 30, 45]) * 60_000);
        shifts.push({ organizationId: org, userId: p.id, clockInAt: start, clockOutAt: end, breakMinutes: hours >= 6 ? 30 : 0, source: "app", approvedAt: end, approvedBy: ownerUserId });
      });
    }
    for (let i = 0; i < shifts.length; i += 200) await tx.insert(timeEntries).values(shifts.slice(i, i + 200));
    // Tax tables the owner already checked in their own business, so the demo's pay stubs show real deductions.
    const checked = await systemDb()
      .select()
      .from(payrollRuleSets)
      .innerJoin(memberships, and(eq(memberships.organizationId, payrollRuleSets.organizationId), eq(memberships.userId, ownerUserId)))
      .where(sql`${payrollRuleSets.verifiedAt} is not null and ${payrollRuleSets.organizationId} <> ${org}`);
    const seen = new Set<string>();
    const copy = checked.map((c) => c.payroll_rule_sets).filter((x) => {
      const k = `${x.jurisdiction}|${x.effectiveFrom}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    if (copy.length)
      await tx.insert(payrollRuleSets).values(copy.map((x) => ({ organizationId: org, jurisdiction: x.jurisdiction, effectiveFrom: x.effectiveFrom, edition: x.edition, parameters: x.parameters, sourceUrl: x.sourceUrl, verifiedAt: x.verifiedAt, verifiedBy: x.verifiedBy, createdBy: ownerUserId })));

    // ---- Customers around Charlottetown, each with a home address on the map.
    const custRows = Array.from({ length: 150 }, (_, i) => {
      const first = pick(FIRST);
      const last = pick(LAST);
      const phone = `(902) 555-01${String(i % 100).padStart(2, "0")}`;
      return { organizationId: org, firstName: first, lastName: last, displayName: `${first} ${last}`, email: `${first}.${last}.${i}@example.com`.toLowerCase(), phone, phoneNormalized: normalizePhone(phone), tags: r() < 0.2 ? ["repeat"] : [] };
    });
    const custs = await tx.insert(customers).values(custRows).returning({ id: customers.id, name: customers.displayName });
    const addrs = await tx
      .insert(addresses)
      .values(
        custs.map((c) => ({
          organizationId: org,
          customerId: c.id,
          line1: `${between(10, 480)} ${pick(STREETS)}`,
          city: "Charlottetown",
          province: "PE",
          postalCode: "C1A 4P3",
          lat: 46.2382 + (r() - 0.5) * 0.09,
          lng: -63.1311 + (r() - 0.5) * 0.14,
          isPrimary: true,
        })) as never,
      )
      .returning({ id: addresses.id, customerId: addresses.customerId });
    const addrOf = new Map(addrs.map((a) => [a.customerId, a.id]));

    // ---- Fourteen months of finished jobs, growing year over year with busy summers and quiet winters.
    const season = [0.25, 0.25, 0.45, 0.9, 1.25, 1.45, 1.5, 1.4, 1.15, 0.85, 0.45, 0.3];
    let jobNo = 1001;
    let invNo = 1001;
    type J = typeof jobs.$inferInsert;
    const jobRows: (J & { _items: { name: string; cents: number }[]; _tech: string[] })[] = [];
    for (let m = 14; m >= 0; m--) {
      const start = new Date(now.getFullYear(), now.getMonth() - m, 1);
      const growth = 1 + (14 - m) * 0.06;
      const daysIn = new Date(start.getFullYear(), start.getMonth() + 1, 0).getDate();
      // The current month gets its share of the days so far, with a handful at least so "this month" isn't empty.
      const count = m === 0 ? Math.max(6, Math.round(26 * season[start.getMonth()] * growth * (now.getDate() / daysIn))) : Math.round(26 * season[start.getMonth()] * growth);
      for (let k = 0; k < count; k++) {
        // The current month only has the days so far, so its sales land in those.
        const lastDay = m === 0 ? now.getDate() : daysIn;
        let at = new Date(start.getFullYear(), start.getMonth(), between(1, lastDay), between(8, 15), pick([0, 30]));
        if (at.getTime() + 2 * 3600_000 > now.getTime()) at = new Date(now.getTime() - between(3, 8) * 3600_000);
        const items = Array.from({ length: r() < 0.35 ? 2 : 1 }, () => pick(SERVICES));
        const sub = items.reduce((a, b) => a + b.cents, 0);
        const tax = Math.round(sub * 0.15);
        const c = pick(custs);
        jobRows.push({
          organizationId: org,
          number: jobNo++,
          customerId: c.id,
          addressId: addrOf.get(c.id),
          title: items.map((x) => x.name).join(" + "),
          status: "completed",
          startsAt: at,
          endsAt: new Date(at.getTime() + 2 * 3600_000),
          completedAt: new Date(at.getTime() + 2 * 3600_000),
          subtotalCents: sub,
          taxCents: tax,
          totalCents: sub + tax,
          salespersonId: r() < 0.4 ? rep.id : null,
          confirmationToken: token(),
          _items: items,
          _tech: r() < 0.3 ? [techs[0].id, pick(techs.slice(1)).id] : [pick(techs).id],
        } as never);
      }
    }
    // Coming up: the next two weeks, plus a few waiting to be scheduled.
    for (let d = 0; d < 14; d++) {
      for (let k = 0; k < between(1, 3); k++) {
        const at = new Date(now.getFullYear(), now.getMonth(), now.getDate() + d, between(8, 15), 0);
        if (at < now) continue;
        const items = [pick(SERVICES)];
        const c = pick(custs);
        jobRows.push({ organizationId: org, number: jobNo++, customerId: c.id, addressId: addrOf.get(c.id), title: items[0].name, status: "scheduled", startsAt: at, endsAt: new Date(at.getTime() + 2 * 3600_000), subtotalCents: items[0].cents, taxCents: Math.round(items[0].cents * 0.15), totalCents: Math.round(items[0].cents * 1.15), confirmationToken: token(), _items: items, _tech: [pick(techs).id] } as never);
      }
    }
    for (let k = 0; k < 4; k++) {
      const items = [pick(SERVICES)];
      const c = pick(custs);
      jobRows.push({ organizationId: org, number: jobNo++, customerId: c.id, addressId: addrOf.get(c.id), title: items[0].name, status: "unscheduled", subtotalCents: items[0].cents, taxCents: Math.round(items[0].cents * 0.15), totalCents: Math.round(items[0].cents * 1.15), confirmationToken: token(), _items: items, _tech: [] } as never);
    }
    const insertedJobs: { id: string; status: string; customerId: string; addressId: string | null; subtotalCents: number; taxCents: number; totalCents: number; completedAt: Date | null }[] = [];
    for (let i = 0; i < jobRows.length; i += 200) {
      const chunk = jobRows.slice(i, i + 200);
      const ins = await tx
        .insert(jobs)
        .values(chunk.map(({ _items, _tech, ...j }) => (void _items, void _tech, j)))
        .returning({ id: jobs.id, status: jobs.status, customerId: jobs.customerId, addressId: jobs.addressId, subtotalCents: jobs.subtotalCents, taxCents: jobs.taxCents, totalCents: jobs.totalCents, completedAt: jobs.completedAt });
      insertedJobs.push(...(ins as unknown as typeof insertedJobs));
      await tx.insert(jobItems).values(chunk.flatMap((j, n) => j._items.map((it, s) => ({ organizationId: org, jobId: ins[n].id, name: it.name, quantity: "1", unitPriceCents: it.cents, sortOrder: s }))) as never);
      const asg = chunk.flatMap((j, n) => j._tech.map((u) => ({ organizationId: org, jobId: ins[n].id, userId: u, active: true })));
      if (asg.length) await tx.insert(jobAssignments).values(asg as never);
    }

    // ---- An invoice for every finished job: nearly all paid, the most recent few still open or overdue.
    const done = insertedJobs.filter((j) => j.status === "completed");
    for (let i = 0; i < done.length; i += 200) {
      const chunk = done.slice(i, i + 200);
      const rows = chunk.map((j) => {
        const issued = j.completedAt!;
        const ageDays = (now.getTime() - issued.getTime()) / 86400_000;
        const paid = ageDays > 40 ? r() < 0.985 : r() < 0.6;
        return {
          organizationId: org,
          number: invNo++,
          customerId: j.customerId,
          jobId: j.id,
          addressId: j.addressId,
          status: paid ? "paid" : "open",
          issuedAt: issued,
          sentAt: issued,
          dueDate: day(new Date(issued.getTime() + 14 * 86400_000)),
          paidAt: paid ? new Date(issued.getTime() + between(0, 12) * 86400_000) : null,
          subtotalCents: j.subtotalCents,
          taxCents: j.taxCents,
          totalCents: j.totalCents,
          amountPaidCents: paid ? j.totalCents : 0,
          publicToken: token(),
          createdBy: ownerUserId,
        };
      });
      const ins = await tx.insert(invoices).values(rows as never).returning({ id: invoices.id });
      const pays = rows.map((x, n) => ({ x, id: ins[n].id })).filter(({ x }) => x.status === "paid");
      if (pays.length)
        await tx.insert(payments).values(
          pays.map(({ x, id }) => ({ organizationId: org, invoiceId: id, customerId: x.customerId, provider: "manual", method: pick(["etransfer", "etransfer", "card", "cash", "cheque"]), status: "succeeded", amountCents: x.totalCents, receivedAt: x.paidAt, recordedBy: ownerUserId })) as never,
        );
    }

    // ---- Leads at every stage, estimates, a dozen service plans, a year of expenses, and doors on the map.
    const stages = await tx.select().from(leadStages).where(eq(leadStages.organizationId, org));
    const open = stages.filter((s) => s.kind === "open");
    await tx.insert(leads).values(
      Array.from({ length: 45 }, (_, i) => {
        const first = pick(FIRST);
        const last = pick(LAST);
        const st = i < 6 ? stages.find((s) => s.kind === "lost") ?? open[0] : pick(open);
        return { organizationId: org, firstName: first, lastName: last, displayName: `${first} ${last}`, email: `lead.${i}@example.com`, phone: `(902) 555-01${String((i + 50) % 100).padStart(2, "0")}`, stageId: st.id, estimatedValueCents: pick(SERVICES).cents * between(1, 3), city: "Charlottetown", lat: 46.2382 + (r() - 0.5) * 0.09, lng: -63.1311 + (r() - 0.5) * 0.14, ownerId: rep.id, createdAt: new Date(now.getTime() - between(0, 60) * 86400_000) };
      }) as never,
    );
    await tx.insert(estimates).values(
      Array.from({ length: 30 }, (_, i) => {
        const items = Array.from({ length: between(1, 3) }, () => pick(SERVICES));
        const sub = items.reduce((a, b) => a + b.cents, 0);
        const sent = new Date(now.getTime() - between(1, 45) * 86400_000);
        return { organizationId: org, number: 1001 + i, customerId: pick(custs).id, title: items.map((x) => x.name).join(" + "), status: pick(["sent", "sent", "viewed", "accepted", "declined"]), subtotalCents: sub, taxCents: Math.round(sub * 0.15), totalCents: Math.round(sub * 1.15), sentAt: sent, publicToken: token(), createdBy: ownerUserId };
      }) as never,
    );
    await tx.insert(servicePlans).values(
      Array.from({ length: 14 }, (_, i) => {
        const startD = new Date(now.getFullYear(), now.getMonth() - between(0, 10), between(1, 28));
        const freq = pick(["quarterly", "twice_per_year", "three_per_year"] as const);
        const visits = freq === "quarterly" ? 4 : freq === "twice_per_year" ? 2 : 3;
        const per = pick(SERVICES).cents + pick(SERVICES).cents;
        const c = pick(custs);
        return { organizationId: org, number: 101 + i, customerId: c.id, addressId: addrOf.get(c.id), name: "Home care plan", status: "active", frequency: freq, startDate: day(startD), endDate: day(new Date(startD.getFullYear() + 1, startD.getMonth(), startD.getDate())), perVisitSubtotalCents: per, perVisitTaxCents: Math.round(per * 0.15), visitsPerTerm: visits, contractValueCents: per * visits, publicToken: token(), signedAt: startD, activatedAt: startD, salespersonId: rep.id };
      }) as never,
    );
    const cats = await tx.select().from(expenseCategories).where(eq(expenseCategories.organizationId, org));
    if (cats.length)
      await tx.insert(expenses).values(
        Array.from({ length: 120 }, () => {
          const v = pick(VENDORS);
          const amount = between(v.min, v.max);
          const tax = Math.round(amount * 0.15);
          return { organizationId: org, vendor: v.vendor, categoryId: pick(cats).id, incurredOn: day(new Date(now.getTime() - between(0, 420) * 86400_000)), amountCents: amount, taxCents: tax, totalCents: amount + tax, createdBy: ownerUserId };
        }) as never,
      );
    await ensureStatuses(tx, org);
    const statuses = await tx.select().from(canvassStatuses).where(eq(canvassStatuses.organizationId, org));
    if (statuses.length)
      await tx.insert(canvassPins).values(
        Array.from({ length: 260 }, () => {
          const visited = new Date(now.getTime() - between(0, 200) * 86400_000);
          return { organizationId: org, lat: 46.2382 + (r() - 0.5) * 0.06, lng: -63.1311 + (r() - 0.5) * 0.09, statusId: pick(statuses).id, visitCount: between(1, 3), lastVisitedAt: visited, lastVisitedBy: rep.id, createdBy: rep.id, address: `${between(10, 480)} ${pick(STREETS)}` };
        }) as never,
      );

    // Keep numbering going from where the demo left off, so new records don't clash.
    await tx.execute(sql`insert into number_sequences (organization_id, key, next_value) values
      (${org}, 'job', ${jobNo}), (${org}, 'invoice', ${invNo}), (${org}, 'estimate', 1031), (${org}, 'plan', 115)
      on conflict (organization_id, key) do update set next_value = excluded.next_value`);
  });
  return { organizationId: org };
}

/** Removes a demo business and its made-up people. Only businesses marked as demos can be removed this way. */
export async function deleteDemoBusiness(organizationId: string) {
  const db = systemDb();
  const [o] = await db.select({ settings: organizations.settings }).from(organizations).where(eq(organizations.id, organizationId));
  if (!(o?.settings as { demo?: boolean } | undefined)?.demo) throw new Error("Only demo businesses can be removed here.");
  const fake = await db
    .select({ id: user.id })
    .from(user)
    .innerJoin(memberships, eq(memberships.userId, user.id))
    .where(and(eq(memberships.organizationId, organizationId), sql`${user.email} like 'demo-%@example.com'`));
  await db.delete(organizations).where(eq(organizations.id, organizationId));
  if (fake.length) await db.delete(user).where(inArray(user.id, fake.map((f) => f.id)));
}
