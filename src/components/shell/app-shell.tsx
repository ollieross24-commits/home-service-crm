import type { ReactNode } from "react";
import { SidebarNav } from "./sidebar";
import { Topbar, type QuickAction } from "./topbar";
import type { NavGroup } from "./nav";

export function AppShell(props: {
  children: ReactNode;
  user: { name: string; email: string | null };
  orgName: string;
  roleName: string | null;
  groups: NavGroup[];
  quickActions: QuickAction[];
  unread: number;
}) {
  return (
    <div className="flex h-dvh overflow-hidden">
      <aside className="hidden shrink-0 border-r border-border lg:block">
        <SidebarNav groups={props.groups} orgName={props.orgName} />
      </aside>
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar user={props.user} orgName={props.orgName} roleName={props.roleName} groups={props.groups} quickActions={props.quickActions} unread={props.unread} />
        <main className="min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1400px] px-4 py-5 sm:px-6 lg:px-8">{props.children}</div>
        </main>
      </div>
    </div>
  );
}
