"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ACTIVE_ORG_COOKIE, getSession, requireActor } from "@/server/auth/context";
import { archiveBusiness, listMyBusinesses, setupOrganization } from "@/server/domain/organizations";
import { formObject, safeAction } from "@/server/actions/run";
import { zodFieldErrors } from "@/server/domain/_core/command";
import { readAddress } from "@/server/actions/address";
import { regionTimezone } from "@/lib/regions";
import { INDUSTRY_KEYS, homeFor } from "@/lib/industries";
import type { ActionState } from "@/lib/action-state";

async function remember(orgId: string) {
  (await cookies()).set(ACTIVE_ORG_COOKIE, orgId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
}

/** Opens another of the user's businesses (only ones they're an active member of). */
export async function switchBusinessAction(orgId: string) {
  const session = await getSession();
  if (!session) redirect("/login");
  const mine = await listMyBusinesses(session.user.id);
  const target = mine.find((b) => b.id === orgId);
  if (!target) return { ok: false as const, message: "You're not a member of that business." };
  await remember(target.id);
  redirect(homeFor(target.industries));
}

const schema = z.object({
  name: z.string().trim().min(2, "Name the business").max(120),
  industries: z.array(z.enum(INDUSTRY_KEYS)).min(1, "Choose what this business does"),
  confirmCharge: z.boolean().optional(),
});

export async function addBusinessAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let go: string | null = null;
  const st = await safeAction(async () => {
    const session = await getSession();
    if (!session) redirect("/login");
    const o = formObject(fd);
    const parsed = schema.safeParse({ name: o.name, industries: fd.getAll("industries[]").map(String), confirmCharge: fd.get("confirmCharge") === "on" });
    const addr = readAddress(o);
    if (!parsed.success || !addr.ok)
      return { ok: false, message: "Please check the highlighted fields.", fieldErrors: { ...addr.fieldErrors, ...(parsed.success ? {} : zodFieldErrors(parsed.error)) }, at: Date.now() };
    const timezone = regionTimezone(addr.value.country, addr.value.province) ?? "America/Halifax";
    const { organizationId } = await setupOrganization(session.user.id, { name: parsed.data.name, ...addr.value, timezone, industries: parsed.data.industries }, { additional: true, confirmCharge: parsed.data.confirmCharge });
    await remember(organizationId);
    go = homeFor(parsed.data.industries);
    return { ok: true, at: Date.now() };
  });
  if (go) redirect(go);
  return st;
}

/** Archives the business being viewed (an owner's extra business) and opens their next one. */
export async function archiveBusinessAction() {
  let go: string | null = null;
  const st = await safeAction(async () => {
    const actor = await requireActor();
    const { next } = await archiveBusiness(actor);
    await remember(next.id);
    go = homeFor(next.industries);
    return { ok: true, at: Date.now() };
  });
  if (go) redirect(go);
  return st;
}
