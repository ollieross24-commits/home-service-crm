import type { ReactNode } from "react";
import { Topbar, type QuickAction } from "./topbar";
import type { NavGroup } from "./nav";
import { BizAccent } from "./biz-accent";
import { BottomTabs } from "./bottom-tabs";
import type { SwitcherProps } from "./sidebar";

export function AppShell(props: {
  children: ReactNode;
  user: { name: string; email: string | null; staff?: boolean };
  orgName: string;
  roleName: string | null;
  groups: NavGroup[];
  quickActions: QuickAction[];
  unread: number;
  switcher: SwitcherProps;
}) {
  return (
    <div className="flex h-dvh overflow-hidden" data-biz={props.switcher.businesses.find((b) => b.id === props.switcher.currentId)?.kind ?? "exterior_cleaning"}>
      <BizAccent kind={props.switcher.businesses.find((b) => b.id === props.switcher.currentId)?.kind ?? "exterior_cleaning"} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar user={props.user} orgName={props.orgName} roleName={props.roleName} groups={props.groups} quickActions={props.quickActions} unread={props.unread} switcher={props.switcher} />
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1440px] px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:py-7">{props.children}</div>
        </main>
        <BottomTabs groups={props.groups} switcher={props.switcher} />
      </div>
    </div>
  );
}
