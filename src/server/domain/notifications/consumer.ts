import "server-only";
import { eq } from "drizzle-orm";
import { registerConsumer, type DomainEventRow } from "@/server/events/registry";
import { systemDb } from "@/server/db/client";
import { customers, estimates, jobs, organizations, payStubs, servicePlans, timeOff, user } from "@/server/db/schema";
import { windowSentence } from "@/lib/booking-windows";
import { formatMoney } from "@/lib/money";
import { notifyMembersWithPermission, notifyUser, notifyUsers } from "./index";

const p = (e: DomainEventRow) => (e.payload ?? {}) as Record<string, unknown>;
const nameOf = async (userId: string | null | undefined) => (userId ? (await systemDb().select({ name: user.name }).from(user).where(eq(user.id, userId)))[0]?.name : null) ?? "Someone";

const STALE_MS = 24 * 60 * 60 * 1000;

/**
 * One consumer per event type, so a retry only repeats that alert. New consumers see the whole event history,
 * so events older than a day are skipped rather than turned into stale alerts.
 */
function on(type: string, handle: (e: DomainEventRow) => Promise<void>, name = `notify.${type}`) {
  registerConsumer({
    name,
    types: [type],
    handle: async (e) => {
      if (Date.now() - new Date(e.occurredAt).getTime() > STALE_MS) return "skipped";
      await handle(e);
    },
  });
}

// Keeps its original consumer name so past events aren't processed again.
on("member.joined", async (e) => {
  await notifyMembersWithPermission(e.organizationId, "team.manage", { type: "member.joined", title: `${await nameOf(e.entityId)} joined the team`, link: "/team" }, { excludeUserId: e.entityId });
}, "notifications.team");

on("lead.created", async (e) => {
  await notifyMembersWithPermission(e.organizationId, "leads.view", { type: "lead.created", title: `New lead: ${String(p(e).name ?? "")}`, link: `/leads/${e.entityId}` }, { excludeUserId: e.actorUserId });
});

async function estimateInfo(id: string) {
  const [r] = await systemDb()
    .select({ number: estimates.number, total: estimates.totalCents, createdBy: estimates.createdBy, customer: customers.displayName })
    .from(estimates)
    .leftJoin(customers, eq(customers.id, estimates.customerId))
    .where(eq(estimates.id, id));
  return r;
}

for (const [type, verb] of [["estimate.viewed", "opened"], ["estimate.accepted", "accepted"], ["estimate.declined", "declined"]] as const) {
  on(type, async (e) => {
    const est = await estimateInfo(e.entityId!);
    if (!est) return;
    const who = est.customer ?? "The customer";
    const n = { type, title: `${who} ${verb} estimate #${est.number}`, body: type === "estimate.declined" && p(e).reason ? `Reason: ${String(p(e).reason)}` : formatMoney(est.total), link: `/estimates/${e.entityId}` };
    // Viewing goes to whoever wrote the estimate; decisions go to everyone who works estimates.
    if (type === "estimate.viewed") {
      if (est.createdBy) await notifyUser(e.organizationId, est.createdBy, n);
    } else if (!p(e).byStaff) await notifyMembersWithPermission(e.organizationId, "estimates.view", n, { excludeUserId: e.actorUserId });
  });
}

on("job.booking_requested", async (e) => {
  const [j] = await systemDb()
    .select({ number: jobs.number, customer: customers.displayName, tz: organizations.timezone })
    .from(jobs)
    .innerJoin(customers, eq(customers.id, jobs.customerId))
    .innerJoin(organizations, eq(organizations.id, jobs.organizationId))
    .where(eq(jobs.id, e.entityId!));
  if (!j) return;
  const start = String(p(e).start ?? "");
  const minutes = Number(p(e).windowMinutes ?? 0);
  const when = start && minutes ? windowSentence(start, minutes, j.tz) : "a time";
  await notifyMembersWithPermission(e.organizationId, "calendar.schedule", { type: "job.booking_requested", title: `${j.customer} asked for ${when}`, body: "Confirm it, pick another time, or decline.", link: `/jobs/${e.entityId}` }, { excludeUserId: e.actorUserId });
});

on("job.assigned", async (e) => {
  const ids = (p(e).userIds as string[] | undefined) ?? [];
  const [j] = await systemDb().select({ number: jobs.number, title: jobs.title, customer: customers.displayName }).from(jobs).leftJoin(customers, eq(customers.id, jobs.customerId)).where(eq(jobs.id, e.entityId!));
  if (!j) return;
  await notifyUsers(e.organizationId, ids, { type: "job.assigned", title: `You're on job #${j.number}${j.customer ? ` for ${j.customer}` : ""}`, body: j.title ?? undefined, link: `/jobs/${e.entityId}` }, { excludeUserId: e.actorUserId });
});

on("payment.received", async (e) => {
  const [c] = p(e).customerId ? await systemDb().select({ name: customers.displayName }).from(customers).where(eq(customers.id, String(p(e).customerId))) : [];
  await notifyMembersWithPermission(
    e.organizationId,
    "payments.view",
    { type: "payment.received", title: `${formatMoney(Number(p(e).amountCents ?? 0))} received${c ? ` from ${c.name}` : ""}`, body: p(e).method ? `By ${String(p(e).method).replace("_", " ")}` : undefined, link: p(e).invoiceId ? `/invoices/${String(p(e).invoiceId)}` : "/payments" },
    { excludeUserId: e.actorUserId },
  );
});

on("service_plan.signed", async (e) => {
  const [sp] = await systemDb().select({ name: servicePlans.name, customer: customers.displayName }).from(servicePlans).innerJoin(customers, eq(customers.id, servicePlans.customerId)).where(eq(servicePlans.id, e.entityId!));
  if (!sp) return;
  await notifyMembersWithPermission(e.organizationId, "service_plans.view", { type: "service_plan.signed", title: `${sp.customer} signed ${sp.name}`, body: formatMoney(Number(p(e).contractValueCents ?? 0)), link: `/service-plans/${e.entityId}` }, { excludeUserId: e.actorUserId });
});

on("time_off.requested", async (e) => {
  const [t] = await systemDb().select().from(timeOff).where(eq(timeOff.id, e.entityId!));
  if (!t) return;
  await notifyMembersWithPermission(e.organizationId, "team.manage", { type: "time_off.requested", title: `${await nameOf(t.userId)} requested time off`, body: `${t.startsOn}${t.endsOn !== t.startsOn ? ` – ${t.endsOn}` : ""}${t.reason ? ` · ${t.reason}` : ""}`, link: `/team/${t.userId}` }, { excludeUserId: t.userId });
});

on("availability.added", async (e) => {
  const { userId, days } = p(e) as { userId: string; days: string[] };
  if (!userId || !days?.length) return;
  const fmt = (d: string) => new Date(`${d}T12:00:00Z`).toLocaleDateString("en-CA", { month: "short", day: "numeric", timeZone: "UTC" });
  const list = days.slice(0, 4).map(fmt).join(", ") + (days.length > 4 ? ` and ${days.length - 4} more` : "");
  await notifyMembersWithPermission(e.organizationId, "team.manage", { type: "availability.added", title: `${await nameOf(userId)} can work ${days.length === 1 ? "another day" : `${days.length} more days`}`, body: list, link: `/availability?person=${userId}` }, { excludeUserId: userId });
});

for (const type of ["time_off.approved", "time_off.declined"]) {
  on(type, async (e) => {
    const [t] = await systemDb().select().from(timeOff).where(eq(timeOff.id, e.entityId!));
    if (!t || t.userId === e.actorUserId) return;
    await notifyUser(e.organizationId, t.userId, { type: "time_off.decided", title: `Your time off ${t.startsOn}${t.endsOn !== t.startsOn ? ` – ${t.endsOn}` : ""} was ${type.endsWith("approved") ? "approved" : "declined"}`, link: `/team/${t.userId}` });
  });
}

on("payroll.approved", async (e) => {
  const stubs = await systemDb().select({ userId: payStubs.userId }).from(payStubs).where(eq(payStubs.payRunId, e.entityId!));
  await notifyUsers(e.organizationId, stubs.map((s) => s.userId), { type: "payroll.stub_ready", title: "Your pay stub is ready", link: "/payroll?tab=mine" });
});

on("payroll.stub_paid", async (e) => {
  await notifyUser(e.organizationId, String(p(e).userId), { type: "payroll.stub_ready", title: `You've been paid ${formatMoney(Number(p(e).netCents ?? 0))}`, link: "/payroll?tab=mine" });
});

