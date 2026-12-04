import "server-only";
import { z } from "zod";
import { and, eq } from "drizzle-orm";
import { memberships } from "@/server/db/schema";
import { sniffType } from "@/server/integrations/storage";
import { appUrl } from "@/lib/app-url";
import { defineCommand, query } from "../_core/command";
import type { Actor } from "../_core/actor";
import { can } from "../_core/actor";
import { forbidden, invalid, notFound } from "../_core/errors";

/**
 * A team member's public profile: photo, title, bio and years in the trade. Customers see it on their job page,
 * so they know who's coming. Everyone edits their own; managers can edit anyone's.
 */
const profileInput = z.object({
  userId: z.uuid().optional(),
  title: z.string().trim().max(60).optional().transform((v) => v || null),
  bio: z.string().trim().max(600).optional().transform((v) => v || null),
  yearsExperience: z.union([z.coerce.number().int().min(0).max(70), z.literal(""), z.null()]).optional().transform((v) => (v === "" || v === undefined ? null : v)),
});

export const updateTeamProfile = defineCommand({
  name: "team.updateProfile",
  permission: null,
  input: profileInput,
  run: async ({ tx, actor }, input) => {
    const who = input.userId ?? actor.userId;
    if (!who) throw forbidden();
    if (who !== actor.userId && !can(actor, "team.manage")) throw forbidden("You can only edit your own profile.");
    const [m] = await tx
      .update(memberships)
      .set({ title: input.title, bio: input.bio, yearsExperience: input.yearsExperience })
      .where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.userId, who)))
      .returning({ id: memberships.id });
    if (!m) throw notFound("Team member");
    return m;
  },
});

export const setTeamPhoto = defineCommand({
  name: "team.setPhoto",
  permission: null,
  input: z.object({ userId: z.uuid().optional(), dataUrl: z.string().max(1_500_000).nullable() }),
  run: async ({ tx, actor }, input) => {
    const who = input.userId ?? actor.userId;
    if (!who) throw forbidden();
    if (who !== actor.userId && !can(actor, "team.manage")) throw forbidden("You can only change your own photo.");
    const [m] = await tx.select({ id: memberships.id }).from(memberships).where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.userId, who)));
    if (!m) throw notFound("Team member");
    if (!input.dataUrl) {
      await tx.update(memberships).set({ photoData: null, photoType: null, photoUrl: null }).where(eq(memberships.id, m.id));
      return { url: null };
    }
    const match = input.dataUrl.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
    if (!match) throw invalid("Choose a PNG, JPG or WebP photo.");
    const bytes = Uint8Array.from(Buffer.from(match[2], "base64"));
    const type = sniffType(bytes);
    if (!type || !["image/png", "image/jpeg", "image/webp"].includes(type)) throw invalid("That file isn't a PNG, JPG or WebP photo.");
    if (bytes.byteLength > 1_000_000) throw invalid("That photo is too big. Try a smaller one.");
    const url = `${appUrl()}/api/team-photo/${m.id}?v=${Date.now().toString(36)}`;
    await tx.update(memberships).set({ photoData: match[2], photoType: type, photoUrl: url }).where(eq(memberships.id, m.id));
    return { url };
  },
});

export async function myTeamProfile(actor: Actor) {
  return query(actor, null, async (tx) => {
    const [m] = await tx
      .select({ title: memberships.title, bio: memberships.bio, yearsExperience: memberships.yearsExperience, photoUrl: memberships.photoUrl })
      .from(memberships)
      .where(and(eq(memberships.organizationId, actor.organizationId), eq(memberships.userId, actor.userId!)));
    return m ?? null;
  });
}
