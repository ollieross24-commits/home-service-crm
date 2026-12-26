import type { ReactNode } from "react";
import Link from "next/link";
import { cn } from "@/lib/utils";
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
  /** Shows Ask Squall. Only for somebody whose own AI key is connected. */
  /** Which AIs this person has: none, the open business's, or that and the account's main one. */
  assistant?: false | "business" | "main";
  /** Days left in the free trial, shown quietly above the top bar. */
  trial?: { daysLeft: number; canPick: boolean } | null;
}) {
  return (
    <div className="flex h-dvh overflow-hidden" data-biz={props.switcher.businesses.find((b) => b.id === props.switcher.currentId)?.kind ?? "exterior_cleaning"}>
      <BizAccent kind={props.switcher.businesses.find((b) => b.id === props.switcher.currentId)?.kind ?? "exterior_cleaning"} />
      <div className="flex min-w-0 flex-1 flex-col">
        {props.trial && (
          <p className={cn("flex h-7 shrink-0 items-center justify-center gap-1.5 bg-surface-2/60 px-3 text-caption text-muted-foreground", props.trial.daysLeft <= 3 && "bg-warning-soft text-foreground")}>
            <span>
              {props.trial.daysLeft} day{props.trial.daysLeft === 1 ? "" : "s"} left in your free trial
            </span>
            {props.trial.canPick && (
              <Link href="/settings/plan" className="font-medium text-primary hover:underline">
                Pick a plan
              </Link>
            )}
          </p>
        )}
        <Topbar user={props.user} orgName={props.orgName} roleName={props.roleName} groups={props.groups} quickActions={props.quickActions} unread={props.unread} switcher={props.switcher} assistant={props.assistant} />
        {/* relative: absolutely positioned content (screen-reader text, chart tables) scrolls with the page instead of
            stretching the document behind the shell, which let the header and tabs scroll away on phones. */}
        <main className="relative min-h-0 flex-1 overflow-y-auto">
          <div className="mx-auto w-full max-w-[1440px] px-4 pb-28 pt-5 sm:px-6 lg:px-8 lg:py-7">{props.children}</div>
        </main>
        <BottomTabs groups={props.groups} switcher={props.switcher} />
      </div>
    </div>
  );
}
