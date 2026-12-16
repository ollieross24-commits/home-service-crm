"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { createGiftCertificate, markGiftShipped, redeemGiftCertificate, saveGiftSettings, updateGiftCertificate, voidGiftCertificate } from "@/server/domain/gift-certificates";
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

/** Takes a certificate's value off an invoice. Called from the invoice page. */
export async function redeemGiftAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    const res = await redeemGiftCertificate(await requireActor(), { code: o.code ?? "", invoiceId: o.invoiceId, amount: o.amount?.trim() ? o.amount : undefined });
    const msg = res.ok ? `Took ${formatMoney(res.data.amountCents, res.data.currency)} off. ${formatMoney(res.data.remainingCents, res.data.currency)} left on ${res.data.code}` : undefined;
    return fromResult(res, msg, [`/invoices/${o.invoiceId}`, PATH]);
  });
}

export async function saveGiftSettingsAction(input: unknown): Promise<ActionState> {
  return safeAction(async () => {
    const res = await saveGiftSettings(await requireActor(), input as never);
    revalidatePath("/settings/gift-certificates");
    return fromResult(res, "Saved");
  });
}
