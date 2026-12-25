"use server";
import { redirect } from "next/navigation";
import { requireActor } from "@/server/auth/context";
import { openTraining } from "@/server/domain/courses/learn";

export async function openTrainingAction(courseId: string) {
  const { token } = await openTraining(await requireActor(), String(courseId));
  redirect(`/learn/c/${token}`);
}
