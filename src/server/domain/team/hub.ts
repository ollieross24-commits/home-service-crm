import "server-only";
import { z } from "zod";
import { and, asc, eq, inArray, isNull, sql } from "drizzle-orm";
import {
  memberships,
  onboardingCompletions,
  onboardingItems,
  organizations,
  user,
} from "@/server/db/schema";
import { periodRange } from "../dashboard";
import { defineCommand, query } from "../_core/command";
import { can, type Actor } from "../_core/actor";
import { invalid, notFound } from "../_core/errors";
import { webUrl } from "../_core/schemas";

// ---------- Onboarding ----------

/** An item with no list of people is for everyone. */
export const isFor = (item: { assignedUserIds: string[] | null }, userId: string | null | undefined) =>
  !item.assignedUserIds || (userId != null && item.assignedUserIds.includes(userId));

const kind = z.enum(["agreement", "video", "task"]);

async function orgSettings(
  tx: Parameters<Parameters<typeof query>[2]>[0],
  orgId: string,
) {
  const [o] = await tx
    .select({ settings: organizations.settings, name: organizations.name })
    .from(organizations)
    .where(eq(organizations.id, orgId));
  return o;
}

/** Everything a manager sees: the items, who has done what, and the company signer. */
export async function onboardingOverview(actor: Actor) {
  return query(actor, "team.view", async (tx) => {
    const items = await tx
      .select()
      .from(onboardingItems)
      .where(
        and(
          eq(onboardingItems.organizationId, actor.organizationId),
          isNull(onboardingItems.archivedAt),
        ),
      )
      .orderBy(asc(onboardingItems.sort), asc(onboardingItems.createdAt));
    const done = await tx
      .select({
        itemId: onboardingCompletions.itemId,
        userId: onboardingCompletions.userId,
        signedName: onboardingCompletions.signedName,
        completedAt: onboardingCompletions.completedAt,
      })
      .from(onboardingCompletions)
      .where(eq(onboardingCompletions.organizationId, actor.organizationId));
    const people = await tx
      .select({
        userId: memberships.userId,
        name: user.name,
        createdAt: memberships.createdAt,
      })
      .from(memberships)
      .innerJoin(user, eq(user.id, memberships.userId))
      .where(
        and(
          eq(memberships.organizationId, actor.organizationId),
          eq(memberships.status, "active"),
        ),
      )
      .orderBy(asc(user.name));
    const o = await orgSettings(tx, actor.organizationId);
    return {
      items,
      done,
      people,
      signer: o?.settings.onboardingSigner ?? null,
      companyName: o?.name ?? actor.organizationName,
    };
  });
}

/** What the signed-in person still has to read, sign or watch. Open to every member. */
export async function myOnboarding(actor: Actor) {
  return query(actor, null, async (tx) => {
    const items = await tx
      .select()
      .from(onboardingItems)
      .where(
        and(
          eq(onboardingItems.organizationId, actor.organizationId),
          isNull(onboardingItems.archivedAt),
        ),
      )
      .orderBy(asc(onboardingItems.sort), asc(onboardingItems.createdAt));
    const done = actor.userId
      ? await tx
          .select()
          .from(onboardingCompletions)
          .where(
            and(
              eq(onboardingCompletions.organizationId, actor.organizationId),
              eq(onboardingCompletions.userId, actor.userId),
            ),
          )
      : [];
    const o = await orgSettings(tx, actor.organizationId);
    return {
      items: items.filter((i) => isFor(i, actor.userId)),
      done,
      signer: o?.settings.onboardingSigner ?? null,
      companyName: o?.name ?? actor.organizationName,
    };
  });
}

export const saveOnboardingItem = defineCommand({
  name: "team.saveOnboardingItem",
  permission: "team.manage",
  input: z.object({
    id: z
      .string()
      .uuid()
      .optional()
      .or(z.literal("").transform(() => undefined)),
    kind,
    title: z.string().trim().min(1, "Give it a title").max(160),
    body: z.string().trim().max(20000).optional(),
    url: z
      .string()
      .trim()
      .max(500)
      .pipe(webUrl("Paste the full link, starting with https://"))
      .optional()
      .or(z.literal("").transform(() => undefined)),
    required: z.boolean().default(true),
    /** An uploaded PDF (already in storage). Set by the upload route, never by a form. */
    fileKey: z.string().max(300).optional(),
    fileName: z.string().max(160).optional(),
    fileHash: z.string().max(80).optional(),
    removeFile: z.boolean().optional(),
    /** Leave out to keep as is; null means everyone; a list means only those people. */
    assignedUserIds: z.array(z.string().uuid()).max(500).nullable().optional(),
  }),
  run: async ({ tx, actor }, v) => {
    if (v.kind === "video" && !v.url)
      throw invalid("Add the video link.", { url: ["Add the video link"] });
    let existing: typeof onboardingItems.$inferSelect | undefined;
    if (v.id) {
      [existing] = await tx
        .select()
        .from(onboardingItems)
        .where(
          and(
            eq(onboardingItems.id, v.id),
            eq(onboardingItems.organizationId, actor.organizationId),
          ),
        );
      if (!existing) throw notFound("Onboarding item");
    }
    const keepsFile = !v.removeFile && Boolean(v.fileKey || existing?.fileKey);
    if (v.kind === "agreement" && !v.body && !keepsFile)
      throw invalid("Paste the agreement text or upload a PDF.", {
        body: ["Paste the agreement text or upload a PDF"],
      });
    const file = v.fileKey
      ? { fileKey: v.fileKey, fileName: v.fileName ?? "agreement.pdf", fileHash: v.fileHash ?? null }
      : v.removeFile
        ? { fileKey: null, fileName: null, fileHash: null }
        : {};
    const values = {
      kind: v.kind,
      title: v.title,
      body: v.body || null,
      url: v.url ?? null,
      required: v.required,
      ...file,
      ...(v.assignedUserIds !== undefined
        ? { assignedUserIds: v.assignedUserIds && v.assignedUserIds.length ? v.assignedUserIds : null }
        : {}),
    };
    if (v.id) {
      const [row] = await tx
        .update(onboardingItems)
        .set(values)
        .where(
          and(
            eq(onboardingItems.id, v.id),
            eq(onboardingItems.organizationId, actor.organizationId),
          ),
        )
        .returning({ id: onboardingItems.id });
      if (!row) throw notFound("Onboarding item");
      /** A replaced or removed PDF is no longer needed once nobody has signed it. */
      const replaced = "fileKey" in file && existing?.fileKey && existing.fileKey !== file.fileKey ? existing.fileKey : null;
      return { ...row, replacedFileKey: replaced };
    }
    const [{ next }] = await tx
      .select({
        next: sql<number>`coalesce(max(${onboardingItems.sort}), 0) + 1`,
      })
      .from(onboardingItems)
      .where(eq(onboardingItems.organizationId, actor.organizationId));
    const [row] = await tx
      .insert(onboardingItems)
      .values({
        ...values,
        organizationId: actor.organizationId,
        sort: Number(next),
      })
      .returning({ id: onboardingItems.id });
    return { ...row, replacedFileKey: null as string | null };
  },
});

export const archiveOnboardingItem = defineCommand({
  name: "team.archiveOnboardingItem",
  permission: "team.manage",
  input: z.object({ id: z.string().uuid() }),
  run: async ({ tx, actor }, v) => {
    await tx
      .update(onboardingItems)
      .set({ archivedAt: new Date() })
      .where(
        and(
          eq(onboardingItems.id, v.id),
          eq(onboardingItems.organizationId, actor.organizationId),
        ),
      );
  },
});

export const setOnboardingSigner = defineCommand({
  name: "team.setOnboardingSigner",
  permission: "team.manage",
  input: z.object({
    name: z.string().trim().min(2, "Type the full name").max(120),
    title: z.string().trim().max(80).optional(),
  }),
  run: async ({ tx, actor }, v) => {
    const o = await orgSettings(tx, actor.organizationId);
    await tx
      .update(organizations)
      .set({
        settings: {
          ...(o?.settings ?? {}),
          onboardingSigner: { name: v.name, title: v.title || undefined },
        },
      })
      .where(eq(organizations.id, actor.organizationId));
  },
});

const signatureImageSchema = z
  .string()
  .max(400_000)
  .regex(/^data:image\/png;base64,[A-Za-z0-9+/=]+$/, "That signature isn't a valid drawing")
  .optional();

type Item = typeof onboardingItems.$inferSelect;

/** Records one person's completion of one item. Agreements keep their name, a copy of what they signed and the name they printed. */
async function recordCompletion(
  tx: Parameters<Parameters<typeof query>[2]>[0],
  actor: Actor,
  item: Item,
  v: { signedName?: string; signatureImage?: string; ip?: string },
) {
  if (!actor.userId) throw invalid("Sign in first.");
  if (!isFor(item, actor.userId)) throw invalid("That isn't assigned to you.");
  const agreement = item.kind === "agreement";
  if (agreement && (!v.signedName || v.signedName.length < 3))
    throw invalid("Type your full name to sign.", {
      signedName: ["Type your full name to sign"],
    });
  await tx
    .insert(onboardingCompletions)
    .values({
      organizationId: actor.organizationId,
      itemId: item.id,
      userId: actor.userId,
      signedName: agreement ? v.signedName! : null,
      signedBody: agreement
        ? (item.body ?? `PDF document: ${item.fileName ?? item.title}${item.fileHash ? ` (SHA-256 ${item.fileHash})` : ""}`)
        : null,
      signatureImage: agreement ? (v.signatureImage ?? null) : null,
      ip: v.ip ?? null,
    })
    .onConflictDoNothing();
}

/** The signed-in person marks an item done. Agreements need their typed full name, which is kept with a copy of the text. */
export const completeOnboardingItem = defineCommand({
  name: "team.completeOnboardingItem",
  permission: null,
  input: z.object({
    itemId: z.string().uuid(),
    signedName: z.string().trim().max(120).optional(),
    signatureImage: signatureImageSchema,
    ip: z.string().max(80).optional(),
  }),
  run: async ({ tx, actor }, v) => {
    const [item] = await tx
      .select()
      .from(onboardingItems)
      .where(
        and(
          eq(onboardingItems.id, v.itemId),
          eq(onboardingItems.organizationId, actor.organizationId),
          isNull(onboardingItems.archivedAt),
        ),
      );
    if (!item) throw notFound("Onboarding item");
    await recordCompletion(tx, actor, item, v);
  },
});

/** One printed name signs several agreements at once. Anything already signed is left alone. */
export const signOnboardingAgreements = defineCommand({
  name: "team.signOnboardingAgreements",
  permission: null,
  input: z.object({
    itemIds: z.array(z.string().uuid()).min(1, "Pick at least one agreement to sign").max(40),
    signedName: z.string().trim().min(3, "Type your full name to sign").max(120),
    signatureImage: signatureImageSchema,
    ip: z.string().max(80).optional(),
  }),
  run: async ({ tx, actor }, v) => {
    const items = await tx
      .select()
      .from(onboardingItems)
      .where(
        and(
          inArray(onboardingItems.id, v.itemIds),
          eq(onboardingItems.organizationId, actor.organizationId),
          eq(onboardingItems.kind, "agreement"),
          isNull(onboardingItems.archivedAt),
        ),
      );
    if (items.length !== new Set(v.itemIds).size)
      throw invalid("One of those agreements was removed. Refresh and try again.");
    for (const item of items) await recordCompletion(tx, actor, item, v);
    return { signed: items.length };
  },
});

// ---------- Menus by role ----------

export const setRoleMenu = defineCommand({
  name: "team.setRoleMenu",
  permission: "team.manage_roles",
  input: z.object({
    roleKey: z.string().min(1).max(80),
    items: z.array(z.string().max(40)).max(60).nullable(),
  }),
  run: async ({ tx, actor }, v) => {
    const o = await orgSettings(tx, actor.organizationId);
    const menus = { ...(o?.settings.roleMenus ?? {}) };
    if (v.items === null) delete menus[v.roleKey];
    else menus[v.roleKey] = v.items;
    await tx
      .update(organizations)
      .set({ settings: { ...(o?.settings ?? {}), roleMenus: menus } })
      .where(eq(organizations.id, actor.organizationId));
  },
});

// ---------- Leaderboard ----------

export type LeaderRow = {
  userId: string;
  name: string;
  color: string | null;
  jobs: number;
  revenueCents: number | null;
  estimatesWon: number;
  soldCents: number | null;
  leads: number;
};

/**
 * This month's scoreboard. Jobs finished (revenue split evenly across the crew), estimates won as salesperson and
 * leads added. Money columns are null for people who can't see the business's numbers.
 */
export async function teamLeaderboard(
  actor: Actor,
  period: "week" | "month" | "year" = "month",
) {
  const showMoney = can(actor, "dashboard.financials");
  const { start, end } = periodRange(period, actor.timezone);
  return query(actor, "team.view", async (tx) => {
    const org = actor.organizationId;
    const rows = await tx.execute<{
      user_id: string;
      name: string;
      color: string | null;
      jobs: number;
      revenue: number;
      won: number;
      sold: number;
      leads: number;
    }>(sql`
      select u.id as user_id, u.name, m.color,
        (select count(*) from jobs j join job_assignments ja on ja.job_id = j.id and ja.active and ja.user_id = u.id
          where j.organization_id = ${org} and j.deleted_at is null and j.status = 'completed'
            and j.completed_at >= ${start.toISOString()}::timestamptz and j.completed_at < ${end.toISOString()}::timestamptz)::int as jobs,
        coalesce((select sum((j.subtotal_cents - j.discount_cents)::numeric / nullif((select count(*) from job_assignments x where x.job_id = j.id and x.active), 0))
          from jobs j join job_assignments ja on ja.job_id = j.id and ja.active and ja.user_id = u.id
          where j.organization_id = ${org} and j.deleted_at is null and j.status = 'completed'
            and j.completed_at >= ${start.toISOString()}::timestamptz and j.completed_at < ${end.toISOString()}::timestamptz), 0)::bigint as revenue,
        (select count(*) from estimates e where e.organization_id = ${org} and e.salesperson_id = u.id and e.accepted_at >= ${start.toISOString()}::timestamptz and e.accepted_at < ${end.toISOString()}::timestamptz)::int as won,
        coalesce((select sum(e.subtotal_cents) from estimates e where e.organization_id = ${org} and e.salesperson_id = u.id and e.accepted_at >= ${start.toISOString()}::timestamptz and e.accepted_at < ${end.toISOString()}::timestamptz), 0)::bigint as sold,
        (select count(*) from leads l where l.organization_id = ${org} and l.deleted_at is null and coalesce(l.owner_id, l.created_by) = u.id and l.created_at >= ${start.toISOString()}::timestamptz and l.created_at < ${end.toISOString()}::timestamptz)::int as leads
      from memberships m
      join "user" u on u.id = m.user_id
      -- colour lives on the membership
      where m.organization_id = ${org} and m.status = 'active'`);
    const out: LeaderRow[] = rows.map((r) => ({
      userId: r.user_id,
      name: r.name,
      color: r.color,
      jobs: Number(r.jobs),
      revenueCents: showMoney ? Number(r.revenue) : null,
      estimatesWon: Number(r.won),
      soldCents: showMoney ? Number(r.sold) : null,
      leads: Number(r.leads),
    }));
    out.sort(
      (a, b) =>
        (b.revenueCents ?? 0) +
          (b.soldCents ?? 0) -
          ((a.revenueCents ?? 0) + (a.soldCents ?? 0)) ||
        b.jobs - a.jobs ||
        b.estimatesWon - a.estimatesWon ||
        b.leads - a.leads,
    );
    return { period, showMoney, rows: out };
  });
}
