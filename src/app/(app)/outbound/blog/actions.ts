"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { safeAction } from "@/server/actions/run";
import { draftBlogPost } from "@/server/domain/ai";
import * as o from "@/server/domain/outbound";
import type { ActionState } from "@/lib/action-state";

const ok = (message: string | undefined, data?: unknown): ActionState => {
  revalidatePath("/outbound/blog", "layout");
  return { ok: true, message, data, at: Date.now() };
};

export async function saveBlogAction(v: Parameters<typeof o.saveBlog.orThrow>[1]): Promise<ActionState> {
  return safeAction(async () => ok("Blog saved", await o.saveBlog.orThrow(await requireActor(), v)));
}
/** `quiet` when saving is only a step on the way to putting the post out. */
export async function savePostAction(v: o.PostInput, quiet = false): Promise<ActionState> {
  return safeAction(async () => ok(quiet ? undefined : "Saved", await o.savePost.orThrow(await requireActor(), v)));
}
export async function publishPostAction(id: string, at: string | null): Promise<ActionState> {
  return safeAction(async () => {
    const { publishedAt } = await o.publishPost.orThrow(await requireActor(), { id, at });
    return ok(!publishedAt ? "Back to a draft. Nobody can open it" : publishedAt > new Date() ? "Planned. It goes out by itself" : "It's out");
  });
}
export async function deletePostAction(id: string): Promise<ActionState> {
  return safeAction(async () => (await o.deletePost.orThrow(await requireActor(), { id }), ok("Post deleted")));
}
export async function draftPostAction(title: string, notes: string): Promise<ActionState> {
  return safeAction(async () => ({ ok: true, at: Date.now(), data: { text: await draftBlogPost(await requireActor(), String(title), String(notes).slice(0, 4000)) } }));
}
