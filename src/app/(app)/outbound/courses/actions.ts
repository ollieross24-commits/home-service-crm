"use server";
import { revalidatePath } from "next/cache";
import { requireActor } from "@/server/auth/context";
import { safeAction } from "@/server/actions/run";
import * as c from "@/server/domain/courses";
import type { ActionState } from "@/lib/action-state";

const ok = (message: string, data?: unknown): ActionState => {
  revalidatePath("/outbound/courses", "layout");
  return { ok: true, message, data, at: Date.now() };
};

export async function saveCourseAction(v: c.CourseInput) {
  return safeAction(async () => ok("Course saved", await c.saveCourse.orThrow(await requireActor(), v)));
}
export async function setCourseLiveAction(id: string, live: boolean) {
  return safeAction(async () => (await c.setCourseLive.orThrow(await requireActor(), { id, live }), ok(live ? "The course is on" : "The course is off. Nobody can open it.")));
}
export async function copyCourseAction(id: string) {
  return safeAction(async () => ok("Copied", await c.copyCourse.orThrow(await requireActor(), { id })));
}
export async function deleteCourseAction(id: string) {
  return safeAction(async () => (await c.deleteCourse.orThrow(await requireActor(), { id }), ok("Course deleted")));
}
export async function addPersonAction(v: { courseId: string; name: string; email: string }) {
  return safeAction(async () => {
    const r = await c.addCourseMember.orThrow(await requireActor(), v);
    return ok(r.isNew ? `${r.name} added` : `${r.name} already has a place`, r);
  });
}
export async function removePersonAction(id: string) {
  return safeAction(async () => (await c.removeCourseMember.orThrow(await requireActor(), { id }), ok("Taken out of the course")));
}
export async function newLinkAction(id: string) {
  return safeAction(async () => ok("New link made. The old one stopped working.", await c.newCourseLink.orThrow(await requireActor(), { id })));
}
export async function emailLinkAction(id: string) {
  return safeAction(async () => (await c.emailCourseLink(await requireActor(), id), ok("Link emailed")));
}
