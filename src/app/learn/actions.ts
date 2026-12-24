"use server";
import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { safeAction } from "@/server/actions/run";
import { answerQuiz, finishLesson, joinCourse, markSeen } from "@/server/domain/courses/learn";
import { sayHelpful, setTalkAlerts, takeDown, writePost, writeReply } from "@/server/domain/courses/talk";
import { precondition } from "@/server/domain/_core/errors";
import { viaCode } from "@/server/security/affiliate-cookie";
import { clientIp, rateLimit } from "@/server/security/rate-limit";
import type { ActionState } from "@/lib/action-state";

/** Nobody here is signed in, so everything is limited per visitor, and per link where there is one. */
const slow = async (what: string, max: number, extra?: { key: string; max: number }) => {
  if (!(await rateLimit(`${what}:${(await clientIp()) ?? "none"}`, max, 3600)) || (extra && !(await rateLimit(`${what}:${extra.key}`, extra.max, 3600)))) throw precondition("That's a lot at once. Wait a bit and try again.");
};
const who = (token: unknown) => String(token).slice(0, 22);

export async function joinCourseAction(slug: string, v: Parameters<typeof joinCourse>[1] & { site?: string }): Promise<ActionState> {
  return safeAction(async () => {
    const { site, ...rest } = v ?? {};
    // Only a robot fills in the hidden box.
    if (site) return { ok: true, at: Date.now(), data: { already: true, emailed: true, agency: "" } };
    const s = String(slug).slice(0, 80);
    await slow("course-join", 10, { key: `all:${s}`, max: 300 });
    const r = await joinCourse(s, rest as Parameters<typeof joinCourse>[1], await viaCode());
    // Whoever joined on this device comes straight back in from the course's page.
    if ("token" in r) (await cookies()).set("squall_course", r.token, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: `/learn/${s}`, maxAge: 180 * 86400 });
    return { ok: true, at: Date.now(), data: r };
  });
}

/** Runs once the page is on screen. */
export async function seenAction(token: string): Promise<void> {
  if (await rateLimit(`course-seen:${who(token)}`, 60, 3600)) await markSeen(String(token)).catch((e) => console.error(e));
}

export async function finishLessonAction(token: string, lessonId: string): Promise<ActionState> {
  return safeAction(async () => {
    await slow("course-done", 300);
    const r = await finishLesson(String(token), String(lessonId));
    revalidatePath(`/learn/c/${token}`, "layout");
    return { ok: true, at: Date.now(), data: r };
  });
}

export async function answerQuizAction(token: string, lessonId: string, answers: Record<string, number>): Promise<ActionState> {
  return safeAction(async () => {
    await slow("course-quiz", 200, { key: who(token), max: 60 });
    const r = await answerQuiz(String(token), String(lessonId), answers);
    if (r.passed) revalidatePath(`/learn/c/${token}`, "layout");
    return { ok: true, at: Date.now(), data: r };
  });
}

// ---- The discussion ----

const talked = (token: string, data?: unknown): ActionState => {
  revalidatePath(`/learn/c/${token}`, "layout");
  return { ok: true, at: Date.now(), data };
};

export async function writePostAction(token: string, v: Parameters<typeof writePost>[1]): Promise<ActionState> {
  return safeAction(async () => {
    await slow("course-post", 40, { key: who(token), max: 10 });
    return talked(token, await writePost(String(token), v));
  });
}
export async function writeReplyAction(token: string, postId: string, v: Parameters<typeof writeReply>[2]): Promise<ActionState> {
  return safeAction(async () => {
    await slow("course-reply", 100, { key: who(token), max: 30 });
    return talked(token, await writeReply(String(token), String(postId), v));
  });
}
export async function takeDownAction(token: string, postId: string): Promise<ActionState> {
  return safeAction(async () => {
    await slow("course-down", 100);
    return talked(token, await takeDown(String(token), String(postId)));
  });
}
export async function helpfulAction(token: string, postId: string, on: boolean): Promise<ActionState> {
  return safeAction(async () => {
    await slow("course-helpful", 300, { key: who(token), max: 120 });
    await sayHelpful(String(token), String(postId), on === true);
    return talked(token);
  });
}
export async function talkAlertsAction(token: string, on: boolean): Promise<ActionState> {
  return safeAction(async () => {
    await slow("course-alerts", 60);
    await setTalkAlerts(String(token), on === true);
    return talked(token);
  });
}
