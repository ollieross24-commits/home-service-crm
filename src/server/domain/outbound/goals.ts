import "server-only";
import { z } from "zod";
import { TZDate } from "@date-fns/tz";
import { addDays, startOfDay, startOfMonth, startOfWeek } from "date-fns";
import { and, eq, inArray, sql } from "drizzle-orm";
import { memberships, outboundGoals, user } from "@/server/db/schema";
import type { Tx } from "@/server/db/client";
import { parseMoneyToCents } from "@/lib/money";
import { defineCommand } from "../_core/command";
import { assertCan, can, type Actor } from "../_core/actor";
import { invalid } from "../_core/errors";
import { assertAgency } from "./gate";
import { teamNumbers } from "./reports";

/** What each person on the team is aiming for, next to what they did. Weeks start on Monday, months on the 1st. */

const G = outboundGoals;

/** An empty box means no goal, which is stored as zero. */
const count = (max: number) =>
  z.union([z.string(), z.number()]).transform((v, ctx) => {
    const n = String(v).trim() === "" ? 0 : Number(v);
    if (Number.isInteger(n) && n >= 0 && n <= max) return n;
    ctx.addIssue({ code: "custom", message: `Use a whole number up to ${max.toLocaleString("en")}` });
    return z.NEVER;
  });
const money = z.union([z.string(), z.number()]).transform((v, ctx) => {
  const c = String(v).trim() === "" ? 0 : parseMoneyToCents(v);
  if (c !== null && c >= 0 && c <= 100_000_000) return c;
  ctx.addIssue({ code: "custom", message: "Use an amount up to 1,000,000" });
  return z.NEVER;
});

export const saveGoals = defineCommand({
  name: "outbound.saveGoals",
  permission: "leads.edit",
  input: z.object({ goals: z.array(z.object({ userId: z.uuid(), dials: count(10_000), meetings: count(1_000), monthly: money })).min(1).max(200) }),
  run: async ({ tx, actor }, { goals }) => {
    await assertAgency(tx, actor);
    // Goals are about other people's numbers, so they're for whoever may see those.
    assertCan(actor, "reports.view");
    const org = actor.organizationId;
    const ids = goals.map((g) => g.userId);
    if (new Set(ids).size !== ids.length) throw invalid("Somebody is in there twice");
    const here = await tx.select({ id: memberships.userId }).from(memberships).where(and(eq(memberships.organizationId, org), eq(memberships.status, "active"), inArray(memberships.userId, ids)));
    if (here.length !== ids.length) throw invalid("Somebody in the list doesn't work here any more. Reload the page.");
    // Always in the same order, so two people saving at once wait for each other instead of getting stuck.
    for (const g of [...goals].sort((a, b) => (a.userId < b.userId ? -1 : 1))) {
      const v = { dials: g.dials, meetings: g.meetings, monthlyCents: g.monthly };
      if (!g.dials && !g.meetings && !g.monthly) await tx.delete(G).where(and(eq(G.organizationId, org), eq(G.userId, g.userId)));
      else await tx.insert(G).values({ organizationId: org, userId: g.userId, ...v }).onConflictDoUpdate({ target: [G.organizationId, G.userId], set: v });
    }
  },
});

/** `null` for money means it's somebody else's and not this person's to see. */
export type TeamMember = { id: string; name: string; dials: number; connects: number; meetings: number; monthlyCents: number | null; goal: { dials: number; meetings: number; monthlyCents: number } };

/** Everybody who did something this week or has a goal, busiest first. */
export async function teamProgress(tx: Tx, actor: Actor, now = new Date()): Promise<TeamMember[]> {
  const org = actor.organizationId;
  const tz = actor.timezone;
  const today = startOfDay(new TZDate(now.getTime(), tz));
  const to = addDays(today, 1);
  const week = await teamNumbers(tx, { org, tz, from: startOfWeek(today, { weekStartsOn: 1 }), to });
  const month = await teamNumbers(tx, { org, tz, from: startOfMonth(today), to });
  const goals = await tx
    .select({ id: user.id, name: user.name, dials: G.dials, meetings: G.meetings, monthlyCents: G.monthlyCents })
    .from(G)
    .innerJoin(user, eq(user.id, G.userId))
    .innerJoin(memberships, and(eq(memberships.userId, G.userId), eq(memberships.organizationId, G.organizationId), eq(memberships.status, "active")))
    .where(eq(G.organizationId, org));
  const all = can(actor, "reports.view");
  const people = new Map([...month.filter((m) => all && m.monthly > 0), ...week, ...goals].map((x) => [x.id, x.name]));
  return [...people]
    .map(([id, name]): TeamMember => {
      const w = week.find((x) => x.id === id);
      const g = goals.find((x) => x.id === id);
      const seesMoney = all || id === actor.userId;
      return {
        id, name, dials: w?.calls ?? 0, connects: w?.reached ?? 0, meetings: w?.meetings ?? 0,
        monthlyCents: seesMoney ? Math.round(Number(month.find((x) => x.id === id)?.monthly ?? 0)) : null,
        goal: { dials: g?.dials ?? 0, meetings: g?.meetings ?? 0, monthlyCents: seesMoney ? (g?.monthlyCents ?? 0) : 0 },
      };
    })
    .sort((a, b) => b.dials - a.dials || b.meetings - a.meetings || a.name.localeCompare(b.name));
}

/** Everybody a goal can be set for, with the goal they have now. */
export const goalsOf = (tx: Tx, organizationId: string) =>
  tx
    .select({ userId: user.id, name: user.name, dials: sql<number>`coalesce(${G.dials}, 0)::int`, meetings: sql<number>`coalesce(${G.meetings}, 0)::int`, monthlyCents: sql<number>`coalesce(${G.monthlyCents}, 0)::int` })
    .from(memberships)
    .innerJoin(user, eq(user.id, memberships.userId))
    .leftJoin(G, and(eq(G.userId, memberships.userId), eq(G.organizationId, memberships.organizationId)))
    .where(and(eq(memberships.organizationId, organizationId), eq(memberships.status, "active")))
    .orderBy(user.name)
    .limit(200);
