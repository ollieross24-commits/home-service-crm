import "server-only";
import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { addresses, customers, invoices, jobAssignments, jobItems, jobs, memberships, organizations, user } from "@/server/db/schema";

/**
 * The customer's page for one job, opened from a link with the job's private token: when it is, who booked it,
 * who's coming (with their photo and a short bio), what it costs, and the terms. No sign-in.
 */
export type PublicPerson = { name: string; title: string | null; bio: string | null; years: number | null; photoUrl: string | null };

const validToken = (t: string) => /^[A-Za-z0-9_-]{16,64}$/.test(t);

async function person(orgId: string, userId: string | null): Promise<PublicPerson | null> {
  if (!userId) return null;
  const [p] = await systemDb()
    .select({ name: user.name, title: memberships.title, bio: memberships.bio, years: memberships.yearsExperience, photoUrl: memberships.photoUrl })
    .from(user)
    .leftJoin(memberships, and(eq(memberships.userId, user.id), eq(memberships.organizationId, orgId)))
    .where(eq(user.id, userId));
  return p ?? null;
}

export async function getPublicJob(token: string) {
  if (!validToken(token)) return null;
  const db = systemDb();
  const [j] = await db.select().from(jobs).where(and(eq(jobs.confirmationToken, token), isNull(jobs.deletedAt)));
  if (!j) return null;
  const [[org], [cust], addr, items, crew, [inv]] = await Promise.all([
    db
      .select({ name: organizations.name, phone: organizations.phone, email: organizations.email, logoUrl: organizations.logoUrl, timezone: organizations.timezone, settings: organizations.settings })
      .from(organizations)
      .where(eq(organizations.id, j.organizationId)),
    db.select({ firstName: customers.firstName, displayName: customers.displayName }).from(customers).where(eq(customers.id, j.customerId)),
    j.addressId ? db.select({ line1: addresses.line1, line2: addresses.line2, city: addresses.city, province: addresses.province, postalCode: addresses.postalCode }).from(addresses).where(eq(addresses.id, j.addressId)) : Promise.resolve([]),
    db.select({ name: jobItems.name, description: jobItems.description, quantity: jobItems.quantity, unitPriceCents: jobItems.unitPriceCents }).from(jobItems).where(eq(jobItems.jobId, j.id)).orderBy(asc(jobItems.sortOrder)),
    db
      .select({ userId: jobAssignments.userId })
      .from(jobAssignments)
      .where(and(eq(jobAssignments.jobId, j.id), eq(jobAssignments.active, true))),
    db
      .select({ token: invoices.publicToken, status: invoices.status })
      .from(invoices)
      .where(and(eq(invoices.jobId, j.id), inArray(invoices.status, ["open", "partially_paid", "paid"])))
      .limit(1),
  ]);
  if (!org) return null;
  const crewPeople = (await Promise.all(crew.map((c) => person(j.organizationId, c.userId)))).filter((p): p is PublicPerson => Boolean(p));
  const bookedBy = await person(j.organizationId, j.salespersonId ?? j.createdBy);
  return {
    org: { name: org.name, phone: org.phone, email: org.email, logoUrl: org.logoUrl, timezone: org.timezone, demo: Boolean(org.settings.demo), beforeAfter: org.settings.documents?.beforeAfter ?? null },
    customer: cust ?? null,
    job: {
      number: j.number,
      title: j.title,
      status: j.status,
      startsAt: j.startsAt,
      endsAt: j.endsAt,
      instructions: j.instructions,
      subtotalCents: j.subtotalCents,
      discountCents: j.discountCents,
      taxCents: j.taxCents,
      totalCents: j.totalCents,
      paymentStatus: j.paymentStatus,
      confirmedAt: j.confirmedAt,
      onlineRequestStatus: j.onlineRequestStatus,
      requestedStart: j.requestedStart,
      arrivalWindowMinutes: j.arrivalWindowMinutes,
    },
    address: addr[0] ?? null,
    items,
    crew: crewPeople,
    bookedBy,
    terms: org.settings.confirmationTerms?.trim() || null,
    invoiceToken: inv?.token ?? null,
  };
}

/** The customer confirms the booking and accepts the terms. Only scheduled jobs that haven't started can be confirmed. */
export async function confirmPublicJob(token: string) {
  if (!validToken(token)) return { ok: false as const, message: "This link isn't valid." };
  const db = systemDb();
  const [j] = await db.select({ id: jobs.id, status: jobs.status, confirmedAt: jobs.confirmedAt }).from(jobs).where(and(eq(jobs.confirmationToken, token), isNull(jobs.deletedAt)));
  if (!j) return { ok: false as const, message: "This link isn't valid." };
  if (j.confirmedAt) return { ok: true as const };
  if (j.status !== "scheduled") return { ok: false as const, message: "This job can't be confirmed any more." };
  await db.update(jobs).set({ confirmedAt: new Date() }).where(eq(jobs.id, j.id));
  return { ok: true as const };
}
