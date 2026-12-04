"use server";
import { requireActor } from "@/server/auth/context";
import { setTeamPhoto, updateTeamProfile } from "@/server/domain/team/profile";
import { formObject, fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function saveProfileAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return safeAction(async () => fromResult(await updateTeamProfile(await requireActor(), formObject(fd) as never), "Profile saved", ["/account", "/team"]));
}

export async function setPhotoAction(dataUrl: string | null, userId?: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await setTeamPhoto(await requireActor(), { dataUrl, userId }), dataUrl ? "Photo saved" : "Photo removed", ["/account", "/team"]));
}
