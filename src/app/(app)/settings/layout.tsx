import type { ReactNode } from "react";
import { requirePagePermission } from "@/server/auth/context";
import { PageHeader } from "@/components/ui/misc";
import { SettingsNav } from "./settings-nav";
import { isPlatformOwner } from "@/server/domain/platform";
import { personalAiReady } from "@/server/domain/ai";
import { mainAiReady } from "@/server/domain/ai/main";
import { can } from "@/server/domain/_core/actor";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const platform = await isPlatformOwner(actor);
  const ai = can(actor, "settings.manage") && (await personalAiReady(actor));
  return (
    <>
      <PageHeader title="Settings" description="How your business works: details, hours, taxes and connections." />
      <div className="flex flex-col gap-5 md:flex-row">
        <SettingsNav platform={platform} ai={ai} main={ai && (await mainAiReady(actor))} />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </>
  );
}
