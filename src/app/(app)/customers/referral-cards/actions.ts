"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { issueReferralCards, issueReferralCardsToPaidCustomers, markCardsPrinted, previewReferralCode, redeemReferralCard, setCardGivenTo, setReferralCardSettings, undoReferralCardUse, voidReferralCard } from "@/server/domain/referrals/cards";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import { formatMoney } from "@/lib/money";
import type { ActionState } from "@/lib/action-state";

const PATH = "/customers/referral-cards";

export async function saveCardSettingsAction(input: { enabled: boolean; amount: string; perHouse: string; neededBeforeOwn: string; autoIssue: boolean; extraTerms: string }): Promise<ActionState> {
  return safeAction(async () => fromResult(await setReferralCardSettings(await requireActor(), input), "Saved", PATH));
}

export async function issueCardsAction(customerId: string): Promise<ActionState> {
  return safeAction(async () => {
    const r = await issueReferralCards(await requireActor(), { customerId });
    if (!r.ok) return fromResult(r);
    revalidatePath(PATH);
    revalidatePath(`/customers/${customerId}`);
    return { ok: true, message: r.data.made ? `Made ${r.data.made} cards` : "This customer already has their cards", at: Date.now() };
  });
}

export async function issueAllCardsAction(): Promise<ActionState> {
  return safeAction(async () => {
    const r = await issueReferralCardsToPaidCustomers(await requireActor(), {});
    if (!r.ok) return fromResult(r);
    revalidatePath(PATH);
    return { ok: true, message: r.data.houses ? `Gave cards to ${r.data.houses} ${r.data.houses === 1 ? "customer" : "customers"}` : "Everyone who has paid already has their cards", at: Date.now() };
  });
}

export async function voidCardAction(id: string, customerId: string): Promise<ActionState> {
  return safeAction(async () => {
    const r = await voidReferralCard(await requireActor(), { id, reason: "" });
    revalidatePath(PATH);
    revalidatePath(`/customers/${customerId}`);
    return fromResult(r, "Card cancelled");
  });
}

export async function undoCardAction(id: string, customerId: string): Promise<ActionState> {
  return safeAction(async () => {
    const r = await undoReferralCardUse(await requireActor(), { id });
    revalidatePath(PATH);
    revalidatePath(`/customers/${customerId}`);
    return fromResult(r, "Taken back off the bill");
  });
}

export async function givenToAction(id: string, givenTo: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await setCardGivenTo(await requireActor(), { id, givenTo }), "Saved", PATH));
}

export async function markPrintedAction(customerId: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await markCardsPrinted(await requireActor(), { customerId }), "Marked as printed", PATH));
}

/** What using a card on an invoice would do, for the box on the invoice page. Changes nothing. */
export async function previewCardAction(code: string, invoiceId: string) {
  if (code.trim().length < 6) return null;
  try {
    return await previewReferralCode(await requireActor(), { code, invoiceId });
  } catch {
    return null;
  }
}

/** Takes a referral card off an invoice. Never messages anyone. */
export async function redeemCardAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => {
    const o = formObject(fd) as Record<string, string>;
    const res = await redeemReferralCard(await requireActor(), { code: String(o.code ?? ""), invoiceId: String(o.invoiceId) });
    if (!res.ok) return fromResult(res);
    revalidatePath(`/invoices/${String(o.invoiceId)}`);
    revalidatePath(PATH);
    const d = res.data;
    return { ok: true, message: `Took ${formatMoney(d.amountCents, d.currency)} off invoice #${d.invoiceNumber}`, at: Date.now(), data: d };
  });
}
