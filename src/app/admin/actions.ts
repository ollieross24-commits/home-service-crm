"use server";
import { revalidatePath } from "next/cache";
import { getSession } from "@/server/auth/context";
import { formObject, safeAction } from "@/server/actions/run";
import * as admin from "@/server/domain/platform/admin";
import type { ActionState } from "@/lib/action-state";

async function who() {
  const s = await getSession();
  return { userId: s?.user.id ?? null };
}

const ok = (message: string, data?: unknown): ActionState => {
  revalidatePath("/admin", "layout");
  return { ok: true, message, at: Date.now(), data };
};

const field = (fd: FormData, k: string) => String(formObject(fd)[k] ?? "");

export async function updateBusinessAction(id: string, _: ActionState, fd: FormData) {
  return safeAction(async () => {
    await admin.updateBusiness(await who(), id, formObject(fd));
    return ok("Business saved");
  });
}

export async function extendTrialAction(id: string, _: ActionState, fd: FormData) {
  return safeAction(async () => {
    const end = await admin.extendTrial(await who(), id, Number(field(fd, "days")));
    return ok(`Trial now ends ${end.toLocaleDateString("en-CA", { month: "long", day: "numeric", year: "numeric" })}`);
  });
}

export async function setCompedAction(id: string, comped: boolean) {
  return safeAction(async () => {
    await admin.setComped(await who(), id, comped);
    return ok(comped ? "Free for good. They won't be asked to pay." : "Back on a 14-day trial");
  });
}

export async function setDiscountAction(id: string, _: ActionState, fd: FormData) {
  return safeAction(async () => {
    await admin.setDiscount(await who(), id, formObject(fd));
    return ok("Discount saved");
  });
}

export async function removeDiscountAction(id: string) {
  return safeAction(async () => {
    await admin.removeDiscount(await who(), id);
    return ok("Discount removed");
  });
}

export async function suspendAction(id: string, _: ActionState, fd: FormData) {
  return safeAction(async () => {
    await admin.setSuspended(await who(), id, true, field(fd, "reason"));
    return ok("Business suspended");
  });
}

export async function unsuspendAction(id: string) {
  return safeAction(async () => {
    await admin.setSuspended(await who(), id, false);
    return ok("Suspension lifted");
  });
}

export async function updatePersonAction(id: string, _: ActionState, fd: FormData) {
  return safeAction(async () => {
    await admin.updatePerson(await who(), id, formObject(fd));
    return ok("Saved");
  });
}

export async function banAction(id: string, _: ActionState, fd: FormData) {
  return safeAction(async () => {
    await admin.setBanned(await who(), id, true, field(fd, "reason"));
    return ok("Banned and signed out everywhere");
  });
}

export async function unbanAction(id: string) {
  return safeAction(async () => {
    await admin.setBanned(await who(), id, false);
    return ok("Ban lifted. They can sign in again.");
  });
}

export async function signOutEverywhereAction(id: string) {
  return safeAction(async () => {
    const n = await admin.signOutEverywhere(await who(), id);
    return ok(n ? `Signed out of ${n} device${n === 1 ? "" : "s"}` : "They weren't signed in anywhere");
  });
}

export async function addStaffAction(_: ActionState, fd: FormData) {
  return safeAction(async () => {
    await admin.addStaff(await who(), field(fd, "email"), field(fd, "role"));
    return ok("Added to Squall staff");
  });
}

export async function changeStaffRoleAction(userId: string, role: string) {
  return safeAction(async () => {
    await admin.changeStaffRole(await who(), userId, role);
    return ok("Role changed");
  });
}

export async function removeStaffAction(userId: string) {
  return safeAction(async () => {
    await admin.removeStaff(await who(), userId);
    return ok("Removed from Squall staff");
  });
}

export async function giveAiAction(_: ActionState, fd: FormData) {
  return safeAction(async () => ok(`${await admin.giveAiByEmail(await who(), field(fd, "email"))} has the AI now`));
}

export async function giveAiToAction(userId: string) {
  return safeAction(async () => ok(`${await admin.giveAiTo(await who(), userId)} has the AI now`));
}

export async function takeAiAction(userId: string) {
  return safeAction(async () => {
    await admin.takeAiFrom(await who(), userId);
    return ok("The AI is off for them");
  });
}
