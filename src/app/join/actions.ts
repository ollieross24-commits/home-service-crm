"use server";
import { cookies } from "next/headers";
import { notFound, redirect } from "next/navigation";
import { publicPlan } from "@/server/domain/clients";
import { PLAN_COOKIE } from "./cookie";

export async function startAction(slug: string) {
  const plan = await publicPlan(String(slug));
  if (!plan) notFound();
  (await cookies()).set(PLAN_COOKIE, plan.p.slug, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 * 24 * 7 });
  redirect("/signup");
}
