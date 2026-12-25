"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { fromResult, safeAction } from "@/server/actions/run";
import { draftSocialPost } from "@/server/domain/ai";
import { connectHook, copySocialPost, deleteSocialPost, disconnectHook, jobPhotos, markPosted, moveSocialPost, planSeveral, saveSocialPost, saveSocialSettings, testHook, undoPosted } from "@/server/domain/social";
import { namesOf, type Network } from "@/lib/social";
import type { ActionState } from "@/lib/action-state";

const done = (message: string, data?: unknown): ActionState => {
  revalidatePath("/social", "layout");
  return { ok: true, message, at: Date.now(), data };
};

export async function savePostAction(v: Parameters<typeof saveSocialPost.orThrow>[1]): Promise<ActionState> {
  return safeAction(async () => done(v.at ? "Planned" : "Saved as an idea", await saveSocialPost.orThrow(await requireActor(), v)));
}
export async function movePostAction(id: string, day: string): Promise<ActionState> {
  return safeAction(async () => fromResult(await moveSocialPost(await requireActor(), { id, day }), "Moved", ["/social"]));
}
export async function copyPostAction(id: string): Promise<ActionState> {
  return safeAction(async () => done("Copied as a new idea", await copySocialPost.orThrow(await requireActor(), { id })));
}
export async function deletePostAction(id: string): Promise<ActionState> {
  return safeAction(async () => (await deleteSocialPost.orThrow(await requireActor(), { id }), done("Deleted")));
}
export async function planSeveralAction(v: Parameters<typeof planSeveral.orThrow>[1]): Promise<ActionState> {
  return safeAction(async () => {
    const { count } = await planSeveral.orThrow(await requireActor(), v);
    return done(`${count} post${count === 1 ? "" : "s"} planned. Fill in the blanks when you're ready.`);
  });
}
export async function markPostedAction(id: string, network: Network, url = ""): Promise<ActionState> {
  return safeAction(async () => {
    const { left } = await markPosted.orThrow(await requireActor(), { id, network, url });
    return done(url ? "Link saved" : left.length ? `Marked as posted. Still to go: ${namesOf(left)}.` : "Posted everywhere");
  });
}
export async function undoPostedAction(id: string, network: Network): Promise<ActionState> {
  return safeAction(async () => (await undoPosted.orThrow(await requireActor(), { id, network }), done("Marked as not posted")));
}
export async function jobPhotosAction(): Promise<ActionState> {
  return safeAction(async () => ({ ok: true, at: Date.now(), data: await jobPhotos(await requireActor()) }));
}
export async function draftPostAction(about: string): Promise<ActionState> {
  return safeAction(async () => ({ ok: true, at: Date.now(), data: { text: await draftSocialPost(await requireActor(), String(about)) } }));
}
export async function saveSettingsAction(v: Parameters<typeof saveSocialSettings.orThrow>[1]): Promise<ActionState> {
  return safeAction(async () => (await saveSocialSettings.orThrow(await requireActor(), v), done("Saved")));
}
export async function connectHookAction(v: { url: string; networks: string[] }): Promise<ActionState> {
  return safeAction(async () => {
    const { service } = await connectHook(await requireActor(), { url: String(v.url), networks: v.networks.map(String) });
    return done(v.url ? `${service} connected` : "Saved");
  });
}
export async function testHookAction(): Promise<ActionState> {
  return safeAction(async () => {
    const { service } = await testHook(await requireActor());
    return done(`Test sent. Look at it in ${service}.`);
  });
}
export async function disconnectHookAction(): Promise<ActionState> {
  return safeAction(async () => (await disconnectHook(await requireActor()), done("Disconnected. You'll get reminders instead.")));
}
