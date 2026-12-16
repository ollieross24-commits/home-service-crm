"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { createGiftCertificate, markGiftShipped, previewGiftCode, redeemGiftCertificate, saveGiftSettings, setGiftLogo, setGiftSignature, updateGiftCertificate, voidGiftCertificate } from "@/server/domain/gift-certificates";
import { notifyGiftApplied, type NoticeResult } from "@/server/domain/gift-certificates/notify";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import { formatMoney } from "@/lib/money";
import type { ActionState } from "@/lib/action-state";

const PATH = "/gift-certificates";

export async function createGiftAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    const res = await createGiftCertificate(await requireActor(), {
      value: String(o.value ?? "").trim() === "" ? undefined : String(o.value),
      toName: String(o.toName ?? ""),
      fromName: String(o.fromName ?? ""),
      showNames: o.showNames === true,
      message: String(o.message ?? ""),
      notes: String(o.notes ?? ""),
      customerId: String(o.customerId ?? "") || undefined,
    });
    return fromResult(res, res.ok ? `Made ${res.data.code}` : undefined, PATH);
  });
}

export async function updateGiftAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    const id = String(o.id);
    const res = await updateGiftCertificate(await requireActor(), {
      id,
      value: String(o.value ?? "").trim() === "" ? undefined : String(o.value),
      toName: String(o.toName ?? ""),
      fromName: String(o.fromName ?? ""),
      showNames: o.showNames === true,
      message: String(o.message ?? ""),
      notes: String(o.notes ?? ""),
      customerId: String(o.customerId ?? "") || null,
    });
    return fromResult(res, "Saved", [PATH, `${PATH}/${id}`]);
  });
}

export async function voidGiftAction(id: string, restore: boolean) {
  return fromResult(await voidGiftCertificate(await requireActor(), { id, restore }), restore ? "Restored" : "Voided", [PATH, `${PATH}/${id}`]);
}

export async function markShippedAction(id: string, shipped: boolean) {
  return fromResult(await markGiftShipped(await requireActor(), { id, shipped }), shipped ? "Marked as shipped" : "Marked as not shipped", [PATH, `${PATH}/${id}`]);
}

/** What using a code on an invoice would do, for the box on the invoice page. Changes nothing. */
export async function previewGiftCodeAction(code: string, invoiceId: string) {
  if (code.trim().length < 6) return null;
  try {
    return await previewGiftCode(await requireActor(), { code, invoiceId });
  } catch {
    return null;
  }
}

/** Takes a certificate's value off an invoice, then (only if asked) tells the customer by email and/or text. Called from the invoice page. */
export async function redeemGiftAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string | boolean>;
    const actor = await requireActor();
    const res = await redeemGiftCertificate(actor, { code: String(o.code ?? ""), invoiceId: String(o.invoiceId), amount: String(o.amount ?? "").trim() ? String(o.amount) : undefined });
    if (!res.ok) return fromResult(res);
    const d = res.data;
    let msg = `Took ${formatMoney(d.amountCents, d.currency)} off. ${formatMoney(d.remainingCents, d.currency)} left on ${d.code}`;
    if (o.notifyEmail === true || o.notifySms === true) {
      const failed = (e: unknown): NoticeResult => ({ status: "not_sent", detail: e instanceof Error ? e.message : "Couldn't send" });
      const n = await notifyGiftApplied(actor, { useId: d.useId, email: o.notifyEmail === true, sms: o.notifySms === true }).catch((e: unknown) => ({ email: failed(e), sms: failed(e) }));
      const told = [o.notifyEmail === true && n.email.status === "sent" && "emailed", o.notifySms === true && n.sms.status === "sent" && "texted"].filter(Boolean).join(" and ");
      const problems = [o.notifyEmail === true && n.email.status !== "sent" ? `Email: ${n.email.detail ?? "not sent."}` : "", o.notifySms === true && n.sms.status !== "sent" ? `Text: ${n.sms.detail ?? "not sent."}` : ""].filter(Boolean);
      if (told) msg += `. Customer ${told}.`;
      if (problems.length) msg += ` ${problems.join(" ")}`;
    }
    revalidatePath(`/invoices/${String(o.invoiceId)}`);
    revalidatePath(PATH);
    return { ok: true, message: msg, at: Date.now(), data: d };
  });
}

export async function saveGiftSettingsAction(input: unknown): Promise<ActionState> {
  return safeAction(async () => {
    const res = await saveGiftSettings(await requireActor(), input as never);
    revalidatePath("/settings/gift-certificates");
    return fromResult(res, "Saved");
  });
}

export async function setGiftLogoAction(dataUrl: string | null): Promise<ActionState> {
  return safeAction(async () => {
    const res = await setGiftLogo(await requireActor(), { dataUrl });
    revalidatePath("/settings/gift-certificates");
    return fromResult(res, dataUrl ? "Logo saved" : "Logo removed");
  });
}

export async function setGiftSignatureAction(dataUrl: string | null): Promise<ActionState> {
  return safeAction(async () => {
    const res = await setGiftSignature(await requireActor(), { dataUrl });
    revalidatePath("/settings/gift-certificates");
    return fromResult(res, dataUrl ? "Signature saved" : "Signature removed");
  });
}
