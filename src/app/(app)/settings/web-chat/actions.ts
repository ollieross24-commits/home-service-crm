"use server";
import { requireActor } from "@/server/auth/context";
import { fromResult, safeAction } from "@/server/actions/run";
import { saveWebChat } from "@/server/domain/webchat";

export async function saveWebChatAction(input: Parameters<typeof saveWebChat>[1]) {
  return safeAction(async () => fromResult(await saveWebChat(await requireActor(), input), "Saved", ["/settings/web-chat"]));
}
