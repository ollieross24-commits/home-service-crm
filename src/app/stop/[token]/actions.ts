"use server";
import { revalidatePath } from "next/cache";
import { stopEmails } from "@/server/domain/outbound/messages";

export async function stopAction(token: string) {
  await stopEmails(token);
  revalidatePath(`/stop/${token}`);
}
