import type { Metadata } from "next";
import { requirePagePermission } from "@/server/auth/context";
import { can } from "@/server/domain/_core/actor";
import { socialSetup } from "@/server/domain/social";
import { SocialSettingsForm } from "./settings-form";

export const metadata: Metadata = { title: "Social post settings" };

export default async function SocialSettingsPage() {
  const actor = await requirePagePermission("marketing.manage");
  const s = await socialSetup(actor);
  return <SocialSettingsForm networks={s.networks} pages={s.pages} hook={s.hook} canConnect={can(actor, "marketing.send")} />;
}
