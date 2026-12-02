"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ChevronDown, PanelLeftClose, PanelLeftOpen } from "lucide-react";
import { useLocalStorage } from "@/lib/use-local-storage";
import { cn } from "@/lib/utils";
import { Tooltip } from "@/components/ui/switch";
import { NAV_ICONS } from "./icons";
import { LIVE_MODULES, type NavGroup } from "./nav";
import { BusinessSwitcher, type Business } from "./business-switcher";

const STORAGE_KEY = "crm.sidebar";

export type SwitcherProps = { businesses: Business[]; currentId: string; canAdd: boolean };

export function SidebarNav({
  groups,
  orgName,
  switcher,
  onNavigate,
  compactAllowed = true,
  collapsed: controlled,
  onToggle,
}: {
  groups: NavGroup[];
  orgName: string;
  switcher: SwitcherProps;
  onNavigate?: () => void;
  compactAllowed?: boolean;
  /** When given, the parent decides whether it's the icon rail or the full menu. */
  collapsed?: boolean;
  onToggle?: () => void;
}) {
  const pathname = usePathname();
  const [prefs, save] = useLocalStorage<{ collapsed: boolean; closedGroups: string[] }>(STORAGE_KEY, { collapsed: false, closedGroups: [] });
  const collapsed = controlled ?? (compactAllowed && prefs.collapsed);
  const toggle = onToggle ?? (() => save({ ...prefs, collapsed: !prefs.collapsed }));

  return (
    <nav className={cn("flex h-full flex-col bg-sidebar transition-[width] duration-150", collapsed ? "w-[60px]" : "w-[232px]")} aria-label="Main">
      <div className={cn("flex h-14 items-center border-b border-border px-2", collapsed && "justify-center px-0")}>
        {switcher.businesses.length ? (
          <BusinessSwitcher businesses={switcher.businesses} currentId={switcher.currentId} canAdd={switcher.canAdd} collapsed={collapsed} />
        ) : (
          <span className="truncate px-1 text-[14px] font-semibold">{orgName}</span>
        )}
      </div>
      <div className="flex-1 overflow-y-auto px-2 py-3">
        {groups.map((g) => {
          const closed = prefs.closedGroups.includes(g.key);
          return (
            <div key={g.key} className="mb-2">
              {!collapsed && (
                <button
                  type="button"
                  onClick={() => save({ ...prefs, closedGroups: closed ? prefs.closedGroups.filter((k) => k !== g.key) : [...prefs.closedGroups, g.key] })}
                  className="flex w-full items-center justify-between rounded px-2 py-1 text-[11.5px] font-semiboldr text-subtle-foreground hover:text-muted-foreground"
                  aria-expanded={!closed}
                >
                  {g.label}
                  <ChevronDown className={cn("size-3.5 transition-transform", closed && "-rotate-90")} />
                </button>
              )}
              {(!closed || collapsed) && (
                <ul className="mt-0.5 space-y-px">
                  {g.items.map((item) => {
                    const Icon = NAV_ICONS[item.icon];
                    const active = pathname === item.href || pathname.startsWith(item.href + "/");
                    const live = LIVE_MODULES.has(item.key);
                    const link = (
                      <Link
                        href={item.href}
                        onClick={onNavigate}
                        aria-current={active ? "page" : undefined}
                        className={cn(
                          "group flex h-8 items-center gap-2.5 rounded-md px-2 text-[13.5px] text-muted-foreground transition-colors hover:bg-sidebar-active hover:text-foreground",
                          active && "bg-sidebar-active font-medium text-foreground",
                          collapsed && "justify-center px-0",
                        )}
                      >
                        {Icon && <Icon className={cn("size-[17px] shrink-0", active ? "text-primary" : "text-subtle-foreground group-hover:text-muted-foreground")} />}
                        {!collapsed && <span className="flex-1 truncate">{item.label}</span>}
                        {!collapsed && !live && <span className="rounded bg-surface-2 px-1 text-[10px] font-medium uppercase text-subtle-foreground">Soon</span>}
                      </Link>
                    );
                    return <li key={item.key}>{collapsed ? <Tooltip content={item.label} side="right">{link}</Tooltip> : link}</li>;
                  })}
                </ul>
              )}
            </div>
          );
        })}
      </div>
      {compactAllowed && (
        <div className="border-t border-border p-2">
          <button
            type="button"
            onClick={toggle}
            className={cn("flex h-8 w-full items-center gap-2 rounded-md px-2 text-[13px] text-muted-foreground hover:bg-sidebar-active", collapsed && "justify-center px-0")}
            aria-label={collapsed ? "Expand menu" : "Collapse menu"}
            aria-expanded={!collapsed}
          >
            {collapsed ? <PanelLeftOpen className="size-4" /> : <PanelLeftClose className="size-4" />}
            {!collapsed && "Minimise"}
          </button>
        </div>
      )}
    </nav>
  );
}
