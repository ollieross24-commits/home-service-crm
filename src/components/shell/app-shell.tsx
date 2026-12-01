import type { ReactNode } from "react";
import { SidebarNav } from "./sidebar";
import { Topbar, type QuickAction } from "./topbar";
import type { NavGroup } from "./nav";
import { BizAccent } from "./biz-accent";
import type { SwitcherProps } from "./sidebar";

export function AppShell(props: {
  children: ReactNode;
  user: { name: string; email: string | null };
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
      <aside className="hidden shrink-0 border-r border-border lg:block">
        <SidebarNav groups={props.groups} orgName={props.orgName} switcher={props.switcher} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar user={props.user} orgName={props.orgName} roleName={props.roleName} groups={props.groups} quickActions={props.quickActions} unread={props.unread} switcher={props.switcher} />
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1400px] px-4 py-5 sm:px-6 lg:px-8">{props.children}</div>
        </main>
      </div>
    </div>
  );
}
