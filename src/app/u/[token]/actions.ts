"use server";
import { revalidatePath } from "next/cache";
import { unsubscribe } from "@/server/domain/marketing";

export async function unsubscribeAction(token: string) {
  const ok = await unsubscribe(token);
  revalidatePath(`/u/${token}`);
  return ok;
}
