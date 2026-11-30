import type { ReactNode } from "react";
import { requirePagePermission } from "@/server/auth/context";
import { PageHeader } from "@/components/ui/misc";
import { SettingsNav } from "./settings-nav";

export default async function SettingsLayout({ children }: { children: ReactNode }) {
  await requirePagePermission(["settings.view", "settings.manage"]);
  return (
    <>
      <PageHeader title="Settings" description="How your business works: details, hours, taxes and connections." />
      <div className="flex flex-col gap-5 md:flex-row">
        <SettingsNav />
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </>
  );
}
