"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { saveNumber } from "@/server/domain/inbox";
import { setMetaPixel } from "@/server/domain/organizations";
import { can } from "@/server/domain/_core/actor";
import { forbidden, precondition } from "@/server/domain/_core/errors";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import { connectQuo, connectQuoFromSibling, disconnectQuo, saveQuoWebhookSecret } from "@/server/integrations/sms/quo-connect";
import { checkOrgEmailDomain, removeOrgEmailDomain, setOrgEmailDomain } from "@/server/integrations/email/connect";
import { disconnectGmail } from "@/server/integrations/email/gmail-oauth";
import { AiError, connectAi, disconnectAi } from "@/server/integrations/ai";
import { sendEmail } from "@/server/integrations/email";
import { agencyEnabled } from "@/server/domain/outbound";
import { checkOwnNumber, connectVoice, disconnectVoice, refreshVoiceNumbers } from "@/server/integrations/voice/twilio";
import { appUrl } from "@/lib/app-url";
import type { ActionState } from "@/lib/action-state";

const PATH = "/settings/integrations";
const done = (message: string, data?: unknown): ActionState => {
  revalidatePath(PATH);
  return { ok: true, message, at: Date.now(), data };
};

async function manager() {
  const actor = await requireActor();
  if (!can(actor, "settings.integrations") && !can(actor, "settings.manage")) throw forbidden("You need permission to manage integrations.");
  return actor;
}

export async function saveNumberAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => fromResult(await saveNumber(await requireActor(), formObject(fd) as never), "Number added", PATH));
}

export async function connectQuoAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const a = await manager();
    const meta = await connectQuo(a.organizationId, a.userId, String(formObject(fd).apiKey ?? ""), `${appUrl()}/api/webhooks/quo/${a.organizationId}`);
    return done(meta.needsSecret ? "Quo connected. One more step for incoming texts." : `Quo connected with ${meta.numbers} number${meta.numbers === 1 ? "" : "s"}`, meta);
  });
}

export async function carryOverQuoAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const a = await manager();
    const o = formObject(fd);
    const ids = [o.numberIds ?? []].flat().map(String);
    const meta = await connectQuoFromSibling(a.organizationId, a.userId!, String(o.fromId ?? ""), ids, `${appUrl()}/api/webhooks/quo/${a.organizationId}`);
    return done(`Quo connected with ${meta.numbers} number${meta.numbers === 1 ? "" : "s"} for this business`, meta);
  });
}

export async function quoSecretAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const a = await manager();
    await saveQuoWebhookSecret(a.organizationId, String(formObject(fd).secret ?? ""));
    return done("Incoming texts are on");
  });
}

export async function disconnectQuoAction(): Promise<ActionState> {
  return safeAction(async () => {
    const a = await manager();
    await disconnectQuo(a.organizationId);
    return done("Quo disconnected");
  });
}

export async function emailDomainAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const a = await manager();
    const o = formObject(fd);
    const meta = await setOrgEmailDomain(a.organizationId, a.userId, String(o.domain ?? ""), String(o.local ?? ""));
    return done(meta.status === "verified" ? "Domain verified" : "Domain added. Add the DNS records below.", meta);
  });
}

export async function checkEmailDomainAction(): Promise<ActionState> {
  return safeAction(async () => {
    const a = await manager();
    const meta = await checkOrgEmailDomain(a.organizationId);
    return done(meta.status === "verified" ? "Verified. Emails now come from your domain." : "Not all records are live yet. Try again in a few minutes.", meta);
  });
}

export async function removeEmailDomainAction(): Promise<ActionState> {
  return safeAction(async () => {
    const a = await manager();
    await removeOrgEmailDomain(a.organizationId);
    return done("Domain removed. Emails to customers are off until you add one.");
  });
}

export async function metaPixelAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const pixelId = String(formObject(fd).pixelId ?? "").replace(/\s/g, "");
    return fromResult(await setMetaPixel(await manager(), { pixelId }), pixelId ? "Pixel saved. Your forms now report leads to Meta." : "Pixel removed", PATH);
  });
}

export async function disconnectGmailAction(): Promise<ActionState> {
  return safeAction(async () => {
    const a = await manager();
    await disconnectGmail(a.organizationId);
    return done("Gmail disconnected");
  });
}

/** Sends a test email to the person who taps it, through whatever this business sends with, and reports the real result. */
export async function sendBusinessTestEmailAction(): Promise<ActionState> {
  return safeAction(async () => {
    const a = await manager();
    if (!a.userEmail) return { ok: false, message: "Your account has no email address.", at: Date.now() };
    const r = await sendEmail({
      organizationId: a.organizationId,
      to: a.userEmail,
      subject: `Test email from ${a.organizationName}`,
      html: `<p>This is a test from Squall. If you can read it, emails from ${a.organizationName} are working.</p>`,
      text: `This is a test from Squall. If you can read it, emails from ${a.organizationName} are working.`,
      category: "settings.test",
    });
    revalidatePath(PATH);
    if (r.status === "sent") return { ok: true, message: `Sent to ${a.userEmail}. Check your inbox.`, at: Date.now() };
    return { ok: false, message: r.error ?? "It wasn't sent", at: Date.now() };
  });
}

export async function connectAiAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const a = await manager();
    const o = formObject(fd);
    await connectAi(a.organizationId, a.userId, { accountId: String(o.accountId ?? ""), token: String(o.token ?? "") }).catch((e) => {
      throw e instanceof AiError ? precondition(e.message) : e;
    });
    return done("AI drafts are on");
  });
}

export async function disconnectAiAction(): Promise<ActionState> {
  return safeAction(async () => {
    await disconnectAi((await manager()).organizationId);
    return done("AI drafts are off");
  });
}

/** Calls inside Squall are part of Outbound, so they're only for the business that has it. */
async function callingManager() {
  const a = await manager();
  if (!(await agencyEnabled(a))) throw forbidden("Calls inside Squall are part of Outbound.");
  return a;
}
const count = (n: number) => `${n} number${n === 1 ? "" : "s"}`;

export async function connectVoiceAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const a = await callingManager();
    const o = formObject(fd);
    const meta = await connectVoice(a.organizationId, a.userId, { accountSid: String(o.accountSid ?? ""), authToken: String(o.authToken ?? "") }, `${appUrl()}/api/webhooks/twilio/${a.organizationId}`);
    return done(meta.numbers.length ? `Twilio connected with ${count(meta.numbers.length)}` : "Twilio connected. Add your number next.");
  });
}

export async function refreshVoiceAction(): Promise<ActionState> {
  return safeAction(async () => {
    const a = await callingManager();
    const numbers = await refreshVoiceNumbers(a.organizationId, a.userId);
    return done(numbers.length ? `${count(numbers.length)} ready to call from` : "Twilio has no numbers for you yet", numbers.map((n) => n.e164));
  });
}

export async function checkOwnNumberAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const a = await callingManager();
    return { ok: true, message: "Twilio is calling that number", at: Date.now(), data: await checkOwnNumber(a.organizationId, String(formObject(fd).phone ?? "")) };
  });
}

export async function disconnectVoiceAction(): Promise<ActionState> {
  return safeAction(async () => {
    await disconnectVoice((await callingManager()).organizationId);
    return done("Twilio disconnected. The dialer calls through your own phone again.");
  });
}
