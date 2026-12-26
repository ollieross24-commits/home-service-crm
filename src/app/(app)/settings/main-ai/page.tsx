import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { requirePagePermission } from "@/server/auth/context";
import { mainAiReady, mainOverview } from "@/server/domain/ai/main";
import { MainAi } from "./main-ai";

export const metadata: Metadata = { title: "Your main AI" };

export default async function MainAiPage() {
  const actor = await requirePagePermission(["settings.manage"]);
  if (!(await mainAiReady(actor))) notFound();
  return <MainAi {...await mainOverview(actor)} here={actor.organizationId} />;
}
