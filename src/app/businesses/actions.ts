"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { ACTIVE_ORG_COOKIE, getSession } from "@/server/auth/context";
import { listMyBusinesses, setupOrganization } from "@/server/domain/organizations";
import { formObject, safeAction } from "@/server/actions/run";
import { zodFieldErrors } from "@/server/domain/_core/command";
import { homeFor } from "@/lib/industries";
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
  kind: z.enum(["exterior_cleaning", "vending"], { error: "Choose what this business does" }),
  province: z.string().length(2).default("PE"),
});

export async function addBusinessAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let go: string | null = null;
  const st = await safeAction(async () => {
    const session = await getSession();
    if (!session) redirect("/login");
    const parsed = schema.safeParse(formObject(fd));
    if (!parsed.success) return { ok: false, message: "Please check the highlighted fields.", fieldErrors: zodFieldErrors(parsed.error), at: Date.now() };
    const { organizationId } = await setupOrganization(session.user.id, { name: parsed.data.name, province: parsed.data.province, timezone: "America/Halifax", industries: [parsed.data.kind] }, { additional: true });
    await remember(organizationId);
    go = homeFor([parsed.data.kind]);
    return { ok: true, at: Date.now() };
  });
  if (go) redirect(go);
  return st;
}
