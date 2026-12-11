"use server";
import { requireActor } from "@/server/auth/context";
import { rotateCalendarFeed, stopCalendarFeed } from "@/server/domain/calendar/feed";
import { fromResult, safeAction } from "@/server/actions/run";
import type { ActionState } from "@/lib/action-state";

export async function makeCalendarLinkAction(): Promise<ActionState> {
  return safeAction(async () => fromResult(await rotateCalendarFeed(await requireActor(), {}), "Your calendar link is ready"));
}

export async function stopCalendarLinkAction(): Promise<ActionState> {
  return safeAction(async () => fromResult(await stopCalendarFeed(await requireActor(), {}), "Calendar link turned off"));
}
