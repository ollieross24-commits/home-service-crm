import "server-only";
import { z } from "zod";
import { and, asc, eq, lte } from "drizzle-orm";
import { subDays } from "date-fns";
import { organizations, outboundReportMail, user } from "@/server/db/schema";
import { systemDb } from "@/server/db/client";
import { loadActor } from "@/server/auth/context";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
import { rateLimit } from "@/server/security/rate-limit";
import { appUrl } from "@/lib/app-url";
import { escapeHtml } from "@/lib/html";
import { formatMoney } from "@/lib/money";
import { change, mailTimes, type MailEvery } from "@/lib/outbound-reports";
import { defineCommand } from "../_core/command";
import { can, type Actor } from "../_core/actor";
import { DomainError, forbidden, precondition } from "../_core/errors";
import { agencyQuery, assertAgency } from "./gate";
import { outboundReport, type OutboundReport } from "./reports";

/** The outbound report by email. It only ever goes to the person who asked for it, at the address they sign in with. */

const R = outboundReportMail;
const mine = (actor: Actor) => and(eq(R.organizationId, actor.organizationId), eq(R.userId, actor.userId!));
const DAYS = { week: 7, month: 30 } as const;

export const myReportMail = (actor: Actor) => agencyQuery(actor, "leads.view", async (tx) => (await tx.select({ every: R.every }).from(R).where(mine(actor)))[0]?.every ?? null);

export const setReportMail = defineCommand({
  name: "outbound.setReportMail",
  permission: "leads.view",
  input: z.object({ every: z.enum(["week", "month"]).nullable() }),
  run: async ({ tx, actor }, { every }) => {
    await assertAgency(tx, actor);
    if (!actor.userId) throw forbidden();
    if (!every) return void (await tx.delete(R).where(mine(actor)));
    const nextAt = mailTimes(every, actor.timezone, new Date()).next;
    await tx.insert(R).values({ organizationId: actor.organizationId, userId: actor.userId, every, nextAt }).onConflictDoUpdate({ target: [R.organizationId, R.userId], set: { every, nextAt } });
  },
});

const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString("en-CA")} ${n === 1 ? one : many}`;
const day = (d: string) => new Intl.DateTimeFormat("en-CA", { timeZone: "UTC", month: "short", day: "numeric" }).format(new Date(`${d}T12:00:00Z`));

/** The email's words, or null when nothing happened in this stretch or the one before. */
export function reportEmail(r: OutboundReport, o: { every: MailEvery; orgName: string; currency: string; everyone: boolean }) {
  const { now, before } = r;
  const sent = r.messages.reduce((s, m) => s + m.sent, 0);
  if (![now, before].some((t) => Object.values(t).some(Boolean)) && !sent && !r.replies) return null;
  const money = (c: number) => formatMoney(c, o.currency, { showCents: false });
  const span = `${day(r.from)} to ${day(r.to)}`;
  const rows: { name: string; value: string; note: string }[] = [
    { name: "Calls made", key: "calls" as const },
    { name: "People reached", key: "reached" as const },
    { name: "Meetings booked", key: "meetings" as const },
    { name: "New prospects", key: "added" as const },
    { name: "Clients won", key: "won" as const },
    { name: "Monthly value won", key: "monthly" as const },
  ].map(({ name, key }) => {
    const show = (n: number) => (key === "monthly" ? money(n) : n.toLocaleString("en-CA"));
    const c = change(now[key], before[key]);
    return { name, value: show(now[key]), note: now[key] === before[key] ? "Same as before" : `${show(before[key])} before${c ? ` (${c.text})` : ""}` };
  });
  const extra = [sent ? `${count(sent, "message")} sent and ${count(r.replies, "reply", "replies")} back.` : null, r.meetings.missed ? `${count(r.meetings.missed, "person", "people")} missed a meeting.` : null].filter((x) => x !== null);
  const sources = r.sources.filter((s) => s.meetings || s.won).slice(0, 3);
  const best = sources.map((s) => `${s.name}: ${[s.meetings ? count(s.meetings, "meeting") : null, s.won ? `${s.won} won` : null].filter(Boolean).join(", ")}`);
  const url = `${appUrl()}/outbound/reports?days=${DAYS[o.every]}`;
  const heading = `${o.everyone ? "Outbound" : "Your outbound"}, ${span}`;
  const foot = `You asked for this ${o.every === "week" ? "every Monday" : "once a month"}. Turn it off at the bottom of the report.`;
  return {
    subject: `${heading}: ${count(now.calls, "call")}, ${count(now.meetings, "meeting")}, ${now.won} won`,
    html: emailLayout({
      businessName: o.orgName,
      heading,
      bodyHtml: `<table width="100%" cellpadding="0" cellspacing="0" style="border-collapse:collapse">${rows.map((x) => `<tr><td style="padding:9px 0;border-bottom:1px solid #f0f0f0">${x.name}</td><td align="right" style="padding:9px 0 9px 12px;border-bottom:1px solid #f0f0f0"><strong>${escapeHtml(x.value)}</strong><br><span style="font-size:12px;color:#6b7280">${escapeHtml(x.note)}</span></td></tr>`).join("")}</table>${extra.length ? `<p style="margin:18px 0 0">${escapeHtml(extra.join(" "))}</p>` : ""}${best.length ? `<p style="margin:18px 0 0">New prospects that got furthest came from:<br>${best.map(escapeHtml).join("<br>")}</p>` : ""}`,
      action: { label: "See the full report", url },
      footer: foot,
    }),
    text: [heading, "", ...rows.map((x) => `${x.name}: ${x.value}. ${x.note}.`), ...(extra.length ? ["", ...extra] : []), ...(best.length ? ["", "New prospects that got furthest came from:", ...best] : []), "", url, "", foot].join("\n"),
  };
}

async function sendReport(actor: Actor, every: MailEvery, lastDay: Date): Promise<"sent" | "quiet" | "failed"> {
  const r = await outboundReport(actor, DAYS[every], null, lastDay);
  const mail = reportEmail(r, { every, orgName: actor.organizationName, currency: actor.currency, everyone: can(actor, "reports.view") });
  if (!mail) return "quiet";
  // The address they sign in with today. An actor made for the timer doesn't carry one.
  const [to] = await systemDb().select({ email: user.email }).from(user).where(eq(user.id, actor.userId!));
  if (!to) return "failed";
  return (await sendEmail({ organizationId: actor.organizationId, to: to.email, category: "notification.outbound_report", ...mail })).status === "sent" ? "sent" : "failed";
}

/** One right now, to see what it looks like. */
export async function sendReportNow(actor: Actor) {
  const every = (await myReportMail(actor)) ?? "week";
  if (!(await rateLimit(`report-mail:${actor.organizationId}:${actor.userId}`, 5, 3600))) throw precondition("You just sent yourself a few. Try again in an hour.");
  const r = await sendReport(actor, every, new Date());
  if (r === "quiet") throw precondition("Nothing was logged lately, so there's nothing to send yet.");
  if (r === "failed") throw precondition("The email didn't go out. Check that email is connected in Settings.");
}

/** Sends what's due, each at most once. */
export async function processReportMail(now = new Date(), limit = 20) {
  const db = systemDb();
  const due = await db.select({ m: R, tz: organizations.timezone }).from(R).innerJoin(organizations, eq(organizations.id, R.organizationId)).where(lte(R.nextAt, now)).orderBy(asc(R.nextAt)).limit(limit);
  let sent = 0;
  for (const { m, tz } of due) {
    const { last, next } = mailTimes(m.every, tz, now);
    // Moved on first, so a problem or a second timer can't send it twice.
    const [claimed] = await db.update(R).set({ nextAt: next }).where(and(eq(R.id, m.id), eq(R.nextAt, m.nextAt))).returning({ id: R.id });
    if (!claimed) continue;
    try {
      const actor = await loadActor(m.userId, m.organizationId);
      // Left, or no longer allowed to see it.
      if (!actor || actor.organizationId !== m.organizationId || !can(actor, "leads.view")) await db.delete(R).where(eq(R.id, m.id));
      else if ((await sendReport(actor, m.every, subDays(last, 1))) === "sent") sent++;
    } catch (e) {
      if (!(e instanceof DomainError)) console.error("report mail", e);
    }
  }
  return { due: due.length, sent };
}
