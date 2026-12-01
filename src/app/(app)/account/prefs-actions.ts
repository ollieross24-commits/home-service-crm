"use server";
import { requireActor } from "@/server/auth/context";
import { saveNotificationPreferences } from "@/server/domain/notifications";
import { fromResult } from "@/server/actions/run";

export async function savePrefsAction(prefs: { type: string; inApp: boolean; email: boolean }[]) {
  return fromResult(await saveNotificationPreferences(await requireActor(), { prefs }), "Saved", "/account");
}
