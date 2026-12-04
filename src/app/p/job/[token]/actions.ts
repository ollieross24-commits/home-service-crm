"use server";
import { revalidatePath } from "next/cache";
import { confirmPublicJob } from "@/server/domain/jobs/public";

export async function confirmJobAction(token: string) {
  const r = await confirmPublicJob(token);
  if (r.ok) revalidatePath(`/p/job/${token}`);
  return r;
}
