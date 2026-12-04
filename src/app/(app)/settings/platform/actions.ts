"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { ACTIVE_ORG_COOKIE, requireActor } from "@/server/auth/context";
import { formObject, safeAction } from "@/server/actions/run";
import { requirePlatformOwner } from "@/server/domain/platform";
import { createDemoBusiness, deleteDemoBusiness } from "@/server/domain/platform/demo";
import { listDemoBusinesses } from "@/server/domain/platform";
import { homeFor } from "@/lib/industries";
import { setUpBilling } from "@/server/integrations/billing";
import { addPlatformDomain, connectPlatformEmail, disconnectPlatformEmail } from "@/server/integrations/email/connect";
import { appUrl } from "@/lib/app-url";
import type { ActionState } from "@/lib/action-state";

const PATH = "/settings/platform";
const ok = (message: string, data?: unknown): ActionState => ({ ok: true, message, at: Date.now(), data });

export async function setUpBillingAction(): Promise<ActionState> {
  return safeAction(async () => {
    await requirePlatformOwner(await requireActor());
    const r = await setUpBilling(`${appUrl()}/api/webhooks/stripe-billing`);
    revalidatePath(PATH);
    return ok(`Subscriptions are on (${r.mode} mode)`);
  });
}

export async function connectEmailAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    await requirePlatformOwner(await requireActor());
    const o = formObject(fd);
    const r = await connectPlatformEmail(String(o.apiKey ?? ""), String(o.from ?? ""));
    revalidatePath(PATH);
    return ok(r.verified ? "Email connected" : "Key saved. Add the DNS records below to finish.", r);
  });
}

export async function addEmailDomainAction(): Promise<ActionState> {
  return safeAction(async () => {
    await requirePlatformOwner(await requireActor());
    const d = await addPlatformDomain();
    revalidatePath(PATH);
    return ok(d.status === "verified" ? "Domain verified" : "Checked. Some records aren't live yet.", d);
  });
}

export async function disconnectEmailAction(): Promise<ActionState> {
  return safeAction(async () => {
    await requirePlatformOwner(await requireActor());
    await disconnectPlatformEmail();
    revalidatePath(PATH);
    return ok("Email disconnected");
  });
}

/** Builds a demo business and opens it. */
export async function createDemoAction(): Promise<ActionState> {
  let go = false;
  const st = await safeAction(async () => {
    const actor = await requirePlatformOwner(await requireActor());
    const { organizationId } = await createDemoBusiness(actor.userId!);
    (await cookies()).set(ACTIVE_ORG_COOKIE, organizationId, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
    go = true;
    return ok("Demo business ready");
  });
  if (go) redirect(homeFor(["exterior_cleaning"]));
  return st;
}

export async function deleteDemoAction(id: string): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requirePlatformOwner(await requireActor());
    const mine = await listDemoBusinesses(actor.userId!);
    if (!mine.some((d) => d.id === id)) return { ok: false, message: "That isn't one of your demo businesses.", at: Date.now() };
    if (id === actor.organizationId) return { ok: false, message: "Switch to another business before removing this one.", at: Date.now() };
    await deleteDemoBusiness(id);
    revalidatePath(PATH);
    return ok("Demo removed");
  });
}

/**
 * Any owner can look around a fully loaded demo business (one per person). It opens the one they have, or builds it.
 * Demo businesses never send real texts or emails, so they can't stand in for a real business.
 */
export async function openMyDemoAction(): Promise<ActionState> {
  let go: string | null = null;
  const st = await safeAction(async () => {
    const actor = await requireActor();
    if (actor.roleKey !== "owner") return { ok: false, message: "Only business owners can open a demo.", at: Date.now() };
    const mine = await listDemoBusinesses(actor.userId!);
    const id = mine[0]?.id ?? (await createDemoBusiness(actor.userId!)).organizationId;
    (await cookies()).set(ACTIVE_ORG_COOKIE, id, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 365 });
    go = homeFor(["exterior_cleaning"]);
    return ok("Demo business ready");
  });
  if (go) redirect(go);
  return st;
}
