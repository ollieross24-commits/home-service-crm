import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { personalAiReady } from "@/server/domain/ai";
import { training } from "@/server/domain/ai/training";
import { Training } from "./training";

export const metadata: Metadata = { title: "Train your AI" };

export default async function TrainAiPage() {
  const actor = await requirePagePermission(["settings.manage"]);
  if (!(await personalAiReady(actor))) notFound();
  return <Training t={await training(actor)} business={actor.organizationName} tz={actor.timezone} />;
}
