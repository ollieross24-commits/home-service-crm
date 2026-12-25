"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { safeAction } from "@/server/actions/run";
import * as c from "@/server/domain/clients";
import type { ActionState } from "@/lib/action-state";

/** Every call checks again that the person owns the agency and Squall (see the guard in domain/clients). */
const ok = (message: string, data?: unknown): ActionState => {
  revalidatePath("/outbound/clients");
  return { ok: true, message, data, at: Date.now() };
};

export async function savePlanAction(v: Parameters<typeof c.savePlan>[1]) {
  return safeAction(async () => ok("Plan saved", await c.savePlan(await requireActor(), v)));
}
export async function archivePlanAction(id: string) {
  return safeAction(async () => (await c.archivePlan(await requireActor(), id), ok("Plan removed")));
}
export async function captureTemplateAction(v: Parameters<typeof c.captureTemplate>[1]) {
  return safeAction(async () => {
    const r = await c.captureTemplate(await requireActor(), v);
    return ok(`Saved: ${r.holds}`);
  });
}
export async function deleteTemplateAction(id: string) {
  return safeAction(async () => (await c.deleteTemplate(await requireActor(), id), ok("Template deleted")));
}
export async function createClientAction(v: Parameters<typeof c.createClient>[1]) {
  return safeAction(async () => {
    const r = await c.createClient(await requireActor(), v);
    return ok("Account opened", r);
  });
}
export async function resendInviteAction(id: string, send: boolean) {
  return safeAction(async () => {
    const r = await c.resendInvite(await requireActor(), id, send);
    return ok(r.emailed ? "Invitation emailed" : "New link made. The old one stopped working.", r);
  });
}
export async function changeClientPlanAction(id: string, v: Parameters<typeof c.changeClientPlan>[2]) {
  return safeAction(async () => (await c.changeClientPlan(await requireActor(), id, v), ok("Plan changed")));
}
export async function pauseClientAction(id: string, reason: string | null) {
  return safeAction(async () => (await c.pauseClient(await requireActor(), id, reason), ok(reason === null ? "Account working again" : "Account paused")));
}
export async function setClientFreeAction(id: string, free: boolean) {
  return safeAction(async () => (await c.setClientFree(await requireActor(), id, free), ok(free ? "Free. They won't be asked to pay." : "Back on their plan")));
}
export async function loadIntoClientAction(id: string, templateId: string) {
  return safeAction(async () => {
    const added = await c.loadIntoClient(await requireActor(), id, templateId);
    const n = Object.values(added).reduce((a, b) => a + b, 0);
    return ok(n ? `${n} ${n === 1 ? "thing" : "things"} added` : "They already have everything in it");
  });
}
export async function leaveClientAction(id: string) {
  return safeAction(async () => (await c.leaveClient(await requireActor(), id), ok("You've left their account")));
}
