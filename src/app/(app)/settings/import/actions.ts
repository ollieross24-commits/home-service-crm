"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { importCrmBatch, type ImportBatchResult } from "@/server/domain/imports";

export async function importBatchAction(input: unknown): Promise<{ ok: true; data: ImportBatchResult } | { ok: false; message: string }> {
  const r = await importCrmBatch(await requireActor(), input as never);
  if (!r.ok) return { ok: false, message: r.error.message };
  revalidatePath("/customers");
  revalidatePath("/settings/import");
  return { ok: true, data: r.data };
}
