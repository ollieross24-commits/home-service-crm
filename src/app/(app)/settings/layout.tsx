import type { ReactNode } from "react";
import { requirePagePermission } from "@/server/auth/context";
import { PageHeader } from "@/components/ui/misc";
import { SettingsNav } from "./settings-nav";
import { isPlatformOwner } from "@/server/domain/platform";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  const actor = await requirePagePermission(["settings.view", "settings.manage"]);
  const platform = await isPlatformOwner(actor);
  return (
    <>
      <PageHeader title="Settings" description="How your business works: details, hours, taxes and connections." />
      <div className="flex flex-col gap-5 md:flex-row">
        <SettingsNav platform={platform} />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </>
  );
}
