"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, Monitor, Moon, Plus, Search, Settings, Sparkles, Sun, UserRound, ShieldCheck } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { Avatar, Kbd } from "@/components/ui/misc";
import { authClient } from "@/lib/auth-client";
import { AskSquall } from "./ask-squall";
import { CommandPalette } from "./command-palette";
import { NotificationsBell } from "./notifications";
import type { SwitcherProps } from "./sidebar";
import { TopNav } from "./top-nav";
import { BusinessSwitcher } from "./business-switcher";
import { NewDot, useHasNewUpdates } from "./whats-new-dot";
import type { NavGroup } from "./nav";

export type QuickAction = { label: string; href: string; module?: string };

export function Topbar({
  user,
  orgName,
  roleName,
  groups,
  quickActions,
  unread,
  switcher,
  assistant = false,
}: {
  user: { name: string; email: string | null; staff?: boolean };
  orgName: string;
  roleName: string | null;
  groups: NavGroup[];
  quickActions: QuickAction[];
  unread: number;
  switcher: SwitcherProps;
  /** Which AIs this person has: none, the open business's, or that and the account's main one. */
  assistant?: false | "business" | "main";
}) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const hasNew = useHasNewUpdates();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setPaletteOpen((o) => !o);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  return (
    <header className="topbar sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 px-3 sm:px-5 lg:h-[60px] lg:gap-4">
      <div className="min-w-0 shrink lg:max-w-52 lg:shrink-0">
        <BusinessSwitcher businesses={switcher.businesses} currentId={switcher.currentId} canAdd={switcher.canAdd} bar />
      </div>
      <TopNav groups={groups} quickActions={quickActions} />

      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        className="hidden h-9 w-full max-w-md items-center gap-2 rounded-lg border border-border bg-surface/70 px-3 text-body text-subtle-foreground hover:border-border-strong sm:flex lg:w-9 lg:shrink-0 lg:justify-center lg:px-0 xl:w-56 xl:justify-start xl:px-3 2xl:w-72"
      >
        <Search className="size-4 shrink-0" aria-hidden />
        <span className="flex-1 truncate text-left lg:sr-only xl:not-sr-only xl:flex-1 xl:truncate">Search customers, jobs…</span>
        <span className="lg:hidden xl:inline">
          <Kbd>Ctrl K</Kbd>
        </span>
      </button>
      <button type="button" onClick={() => setPaletteOpen(true)} aria-label="Search" className="ml-auto grid size-10 shrink-0 place-items-center rounded-full bg-surface-2/80 text-foreground hover:bg-surface-2 sm:hidden">
        <Search className="size-[19px]" aria-hidden />
      </button>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} navItems={groups.flatMap((g) => g.items)} actions={quickActions} />

      <div className="flex shrink-0 items-center gap-1.5 sm:ml-auto lg:ml-0">
        {quickActions.length > 0 && (
          <Dropdown>
            <DropdownTrigger asChild>
              <Button size="sm" aria-label="Create" className="size-10 rounded-full p-0 sm:h-8 sm:w-auto sm:px-3.5 [&_svg]:size-[19px] sm:[&_svg]:size-4">
                <Plus /> <span className="hidden sm:inline">Create</span>
              </Button>
            </DropdownTrigger>
            <DropdownContent>
              <DropdownLabel>Create</DropdownLabel>
              {quickActions.map((a) => (
                <DropdownItem key={a.href} onSelect={() => router.push(a.href)}>
                  {a.label}
                </DropdownItem>
              ))}
            </DropdownContent>
          </Dropdown>
        )}
        {groups.some((g) => g.items.some((i) => i.key === "settings")) && (
          <Link href="/settings" aria-label="Settings" title="Settings" className="hidden size-9 shrink-0 place-items-center rounded-full text-muted-foreground hover:bg-surface-2 hover:text-foreground sm:grid">
            <Settings className="size-[18px]" aria-hidden />
          </Link>
        )}
        {assistant && <AskSquall kind={switcher.businesses.find((b) => b.id === switcher.currentId)?.kind ?? "exterior_cleaning"} business={{ id: switcher.currentId, name: orgName }} main={assistant === "main"} />}
        <NotificationsBell initialUnread={unread} />
        <Dropdown>
          <DropdownTrigger asChild>
            <button type="button" className="relative ml-1 rounded-full" aria-label={hasNew ? "Account menu, there are new updates" : "Account menu"}>
              <Avatar name={user.name} size={30} />
              {hasNew && <NewDot className="absolute -right-0.5 -top-0.5 ring-2 ring-background" />}
            </button>
          </DropdownTrigger>
          <DropdownContent className="w-60">
            <div className="px-2 py-2">
              <p className="truncate text-body font-medium">{user.name}</p>
              <p className="truncate text-small text-muted-foreground">{user.email}</p>
              {roleName && <p className="mt-0.5 text-caption text-subtle-foreground">{roleName} · {orgName}</p>}
            </div>
            <DropdownSeparator />
            <DropdownItem asChild>
              <Link href="/account">
                <UserRound /> Account & security
              </Link>
            </DropdownItem>
            <DropdownItem asChild>
              <Link href="/whats-new">
                <Sparkles /> What&apos;s new {hasNew && <NewDot className="ml-auto" />}
              </Link>
            </DropdownItem>
            {user.staff && (
              <DropdownItem asChild>
                <Link href="/admin">
                  <ShieldCheck /> Squall admin
                </Link>
              </DropdownItem>
            )}
            {groups.some((g) => g.items.some((i) => i.key === "settings")) && (
              <DropdownItem asChild>
                <Link href="/settings">
                  <Settings /> Settings
                </Link>
              </DropdownItem>
            )}
            <DropdownSeparator />
            <DropdownLabel>Theme</DropdownLabel>
            {(
              [
                ["light", "Light", Sun],
                ["dark", "Dark", Moon],
                ["system", "System", Monitor],
              ] as const
            ).map(([v, label, Icon]) => (
              <DropdownItem key={v} onSelect={(e) => { e.preventDefault(); setTheme(v); }}>
                <Icon /> {label} {theme === v && <span className="ml-auto text-primary">•</span>}
              </DropdownItem>
            ))}
            <DropdownSeparator />
            <DropdownItem
              onSelect={async () => {
                await authClient.signOut();
                router.push("/login");
                router.refresh();
              }}
            >
              <LogOut /> Sign out
            </DropdownItem>
          </DropdownContent>
        </Dropdown>
      </div>
    </header>
  );
}
