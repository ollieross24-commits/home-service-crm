"use server";
import { redirect } from "next/navigation";
import { requireActor } from "@/server/auth/context";
import { billingPortal, connectStripe, startSubscription } from "@/server/domain/billing";
import { toResult } from "@/server/domain/_core/command";

async function go(fn: () => Promise<string>) {
  let url: string;
  try {
    url = await fn();
  } catch (e) {
    const r = toResult(e);
    return { ok: false as const, message: r.ok ? "Something went wrong" : r.error.message };
  }
  redirect(url);
}

export async function subscribeAction() {
  return go(async () => startSubscription(await requireActor()));
}
export async function portalAction() {
  return go(async () => billingPortal(await requireActor()));
}
export async function connectStripeAction() {
  return go(async () => connectStripe(await requireActor()));
}
