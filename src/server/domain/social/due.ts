import "server-only";
import { and, asc, eq, isNotNull, isNull, lte, sql } from "drizzle-orm";
import { systemDb, withSystemTenant } from "@/server/db/client";
import { files, memberships, organizations, roles, socialPosts } from "@/server/db/schema";
import { hasPermission } from "@/server/auth/permissions";
import { sendToHook } from "@/server/integrations/social-hook";
import { AUTO_LATE_HOURS, captionFor, namesOf, network, notesFor, titleOf, type Network } from "@/lib/social";
import { planLocked } from "../billing/gate";
import { notifyMembersWithPermission, notifyUser } from "../notifications";
import { finish, hookOf, linkOn, settingsIn, type SocialPost } from "./index";
import { pictureUrl } from "./pictures";

const P = socialPosts;

/** Whoever wrote it, while they still look after posts here. Otherwise everyone who does. */
async function tell(p: SocialPost, note: { title: string; body: string }) {
  const n = { type: "social.due", link: `/social/${p.id}`, ...note };
  if (p.createdBy) {
    const [m] = await systemDb()
      .select({ permissions: roles.permissions })
      .from(memberships)
      .innerJoin(roles, eq(roles.id, memberships.roleId))
      .where(and(eq(memberships.organizationId, p.organizationId), eq(memberships.userId, p.createdBy), eq(memberships.status, "active")));
    if (m && hasPermission(m.permissions, "marketing.manage")) return notifyUser(p.organizationId, p.createdBy, n);
  }
  return notifyMembersWithPermission(p.organizationId, "marketing.manage", n);
}

/** Hands one post to Make or Zapier for the networks set up there. Returns what still has to be done by hand. */
async function handOver(p: SocialPost, org: { name: string; timezone: string }): Promise<{ left: Network[]; service: string | null; failed: boolean }> {
  const left = p.networks.filter((n) => !p.posted[n]);
  const hook = await hookOf(p.organizationId);
  if (!hook) return { left, service: null, failed: false };
  const ctx = { organizationId: p.organizationId, userId: null };
  const settings = await withSystemTenant(ctx, (tx) => settingsIn(tx, p.organizationId));
  const types = p.pictures.length ? await systemDb().select({ id: files.id, type: files.contentType }).from(files).where(and(eq(files.organizationId, p.organizationId), eq(files.entityType, "social"), isNull(files.deletedAt))) : [];
  const pictures = p.pictures.flatMap((id) => types.filter((t) => t.id === id).map((t) => pictureUrl(id, t.type)));
  const still: Network[] = [];
  let failed = false;
  for (const n of left) {
    if (!hook.networks.includes(n)) {
      still.push(n);
      continue;
    }
    const link = linkOn(p, settings.links, n);
    const text = captionFor(p, n, link);
    const stop = pictures.length < p.pictures.length ? "One of its pictures is gone. Add it again." : notesFor(n, text, pictures.length, link).find((x) => x.stop)?.text;
    const set = (v: { posted?: boolean; problem?: string }) =>
      withSystemTenant(ctx, async (tx) => {
        const [now] = await tx.select().from(P).where(and(eq(P.id, p.id), eq(P.organizationId, p.organizationId))).for("update");
        if (!now) return;
        const problems = { ...now.problems };
        delete problems[n];
        if (v.problem) problems[n] = v.problem;
        const posted = v.posted ? { ...now.posted, [n]: { at: new Date().toISOString(), by: hook.service, how: "auto" as const } } : now.posted;
        await tx.update(P).set({ problems, posted }).where(eq(P.id, p.id));
        await finish(tx, { ...now, posted }, org.timezone);
      });
    if (stop) {
      await set({ problem: `It didn't go out by itself. ${stop}` });
      still.push(n);
      failed = true;
      continue;
    }
    // Written down before it's sent: if we stop halfway, nobody is told it's safe to post again.
    const unsure = `We handed it to ${hook.service} and never heard back. Look at your page before you post it by hand.`;
    await set({ problem: unsure });
    const r = await sendToHook(hook.url, {
      event: "social_post", test: false, post_id: p.id, network: n, network_name: network(n).name, business: org.name, text, link, picture: pictures[0] ?? null, pictures, planned_for: p.scheduledAt?.toISOString() ?? null,
    });
    if (r.state === "ok") await set({ posted: true });
    else {
      await set({ problem: r.state === "no" ? `${r.why} Nothing was posted.` : `${r.why} Look at your page before you post it by hand.` });
      still.push(n);
      failed = true;
    }
  }
  return { left: still, service: hook.service, failed };
}

/** Posts whose time has come: handed on where that's set up, and a reminder for the rest. Each one is dealt with once. */
export async function processDuePosts(now = new Date(), limit = 25) {
  const db = systemDb();
  const due = await db
    .select({ id: P.id, org: { id: organizations.id, name: organizations.name, timezone: organizations.timezone } })
    .from(P)
    .innerJoin(organizations, eq(organizations.id, P.organizationId))
    .where(and(isNull(P.remindedAt), isNull(P.doneAt), isNotNull(P.scheduledAt), lte(P.scheduledAt, now), isNull(organizations.deletedAt), isNull(organizations.suspendedAt)))
    .orderBy(asc(P.scheduledAt))
    .limit(limit);
  let reminded = 0;
  for (const d of due) {
    // Whoever sets this first has it, so two checks at once can't send it twice.
    const [p] = await db
      .update(P)
      .set({ remindedAt: now })
      .where(and(eq(P.id, d.id), isNull(P.remindedAt), isNull(P.doneAt), sql`${P.scheduledAt} <= ${now.toISOString()}::timestamptz`))
      .returning();
    if (!p) continue;
    try {
      const late = now.getTime() - p.scheduledAt!.getTime() > AUTO_LATE_HOURS * 3600_000;
      const r = p.auto && !late && !(await planLocked(p.organizationId)) ? await handOver(p, d.org) : { left: p.networks.filter((n) => !p.posted[n]), service: null, failed: false };
      if (!r.left.length) continue;
      await tell(p, {
        title: r.failed ? `A post needs you: ${namesOf(r.left)}` : `Time to post: ${namesOf(r.left)}`,
        body: `${titleOf(p)}${p.auto && late ? "\n\nIts time passed while Squall wasn't running, so it wasn't posted by itself." : ""}`,
      });
      reminded++;
    } catch (e) {
      console.error("social post", p.id, e);
    }
  }
  return { due: due.length, reminded };
}
