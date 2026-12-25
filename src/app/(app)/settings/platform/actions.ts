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
import { connectHook, dropHook } from "@/server/integrations/email/hook";
import { replySettings, testReplies, turnOffReplies, turnOnReplies } from "@/server/integrations/email/replies";
import { AiError, connectPersonalAi, disconnectPersonalAi } from "@/server/integrations/ai";
import { precondition } from "@/server/domain/_core/errors";
import { appUrl } from "@/lib/app-url";
import { sendEmail } from "@/server/integrations/email";
import { emailLayout } from "@/server/integrations/email/templates";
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

/** The signed-in Squall owner's own AI key: works in every business they open, for them alone. */
export async function connectMyAiAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requirePlatformOwner(await requireActor());
    const o = formObject(fd);
    await connectPersonalAi(actor.userId!, { accountId: String(o.accountId ?? ""), token: String(o.token ?? "") }).catch((e) => {
      throw e instanceof AiError ? precondition(e.message) : e;
    });
    revalidatePath(PATH);
    return ok("AI drafts are on for you, in every business");
  });
}

export async function disconnectMyAiAction(): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requirePlatformOwner(await requireActor());
    await disconnectPersonalAi(actor.userId!);
    revalidatePath(PATH);
    return ok("Your AI drafts are off");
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

/** Sends a test email to the signed-in owner and reports exactly what the mail server said. */
export async function sendTestEmailAction(): Promise<ActionState> {
  return safeAction(async () => {
    const actor = await requirePlatformOwner(await requireActor());
    if (!actor.userEmail) return { ok: false, message: "Your account has no email address.", at: Date.now() };
    const r = await sendEmail({
      organizationId: null,
      to: actor.userEmail,
      subject: "Squall test email",
      category: "auth.test",
      html: emailLayout({ businessName: "Squall", heading: "Email works", bodyHtml: "<p>Squall can send sign-in emails, invitations and alerts.</p>" }),
      text: "Squall can send sign-in emails, invitations and alerts.",
    });
    if (r.status === "sent") return ok(`Test email sent to ${actor.userEmail}. Check your spam folder if it isn't in your inbox.`);
    return { ok: false, message: `Not sent: ${r.error ?? "unknown error"}`, at: Date.now() };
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

const testSent = ({ to, error }: Awaited<ReturnType<typeof testReplies>>): ActionState =>
  error ? { ok: false, message: `The test email didn't go out: ${error}. Send any email to ${to} from your own mail app instead.`, at: Date.now() } : ok("Test email sent. This page updates when it arrives.");

export async function turnOnRepliesAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    await requirePlatformOwner(await requireActor());
    await turnOnReplies(String(formObject(fd).address ?? ""));
    revalidatePath(PATH);
    return testSent(await testReplies());
  });
}

export async function testRepliesAction(): Promise<ActionState> {
  return safeAction(async () => {
    await requirePlatformOwner(await requireActor());
    return testSent(await testReplies());
  });
}

export async function turnOffRepliesAction(): Promise<ActionState> {
  return safeAction(async () => {
    await requirePlatformOwner(await requireActor());
    await turnOffReplies();
    revalidatePath(PATH);
    return ok("Replies are off. They still reach your own mailbox.");
  });
}

export async function watchEmailsAction(): Promise<ActionState> {
  return safeAction(async () => {
    await requirePlatformOwner(await requireActor());
    await connectHook(Boolean(await replySettings()));
    revalidatePath(PATH);
    return ok("Squall now hears about emails that come back");
  });
}

export async function stopWatchingEmailsAction(): Promise<ActionState> {
  return safeAction(async () => {
    await requirePlatformOwner(await requireActor());
    if (await replySettings()) return { ok: false, message: "Turn off email replies first. They use the same connection.", at: Date.now() };
    await dropHook();
    revalidatePath(PATH);
    return ok("Turned off");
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
