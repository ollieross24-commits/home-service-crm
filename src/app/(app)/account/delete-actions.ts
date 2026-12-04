"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { auth } from "@/server/auth/auth";
import { requireActor } from "@/server/auth/context";
import { safeAction } from "@/server/actions/run";
import { deleteBusiness, deleteMyAccount } from "@/server/domain/account";
import type { ActionState } from "@/lib/action-state";

async function passwordOk(password: string) {
  return auth.api
    .verifyPassword({ body: { password }, headers: await headers() })
    .then(() => true)
    .catch(() => false);
}

export async function deleteAccountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let done = false;
  const st = await safeAction(async () => {
    const actor = await requireActor();
    if (String(fd.get("confirm") ?? "").trim().toUpperCase() !== "DELETE") return { ok: false, message: "Type DELETE to confirm.", fieldErrors: { confirm: ["Type DELETE"] }, at: Date.now() };
    if (!(await passwordOk(String(fd.get("password") ?? "")))) return { ok: false, message: "That password isn't right.", fieldErrors: { password: ["Wrong password"] }, at: Date.now() };
    await deleteMyAccount(actor);
    done = true;
    return { ok: true, at: Date.now() };
  });
  if (done) redirect("/login?deleted=account");
  return st;
}

export async function deleteBusinessAction(_: ActionState, fd: FormData): Promise<ActionState> {
  let done = false;
  const st = await safeAction(async () => {
    const actor = await requireActor();
    if (!(await passwordOk(String(fd.get("password") ?? "")))) return { ok: false, message: "That password isn't right.", fieldErrors: { password: ["Wrong password"] }, at: Date.now() };
    await deleteBusiness(actor, String(fd.get("name") ?? ""));
    done = true;
    return { ok: true, at: Date.now() };
  });
  if (done) redirect("/");
  return st;
}
