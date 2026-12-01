"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { LogOut, Menu, Monitor, Moon, Plus, Search, Sun, UserRound } from "lucide-react";
import { useTheme } from "next-themes";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { Avatar, Kbd } from "@/components/ui/misc";
import { Sheet, SheetContent } from "@/components/ui/dialog";
import { authClient } from "@/lib/auth-client";
import { CommandPalette } from "./command-palette";
import { NotificationsBell } from "./notifications";
import { SidebarNav, type SwitcherProps } from "./sidebar";
import type { NavGroup } from "./nav";

export type QuickAction = { label: string; href: string };

export function Topbar({
  user,
  orgName,
  roleName,
  groups,
  quickActions,
  unread,
  switcher,
}: {
  user: { name: string; email: string | null };
  orgName: string;
  roleName: string | null;
  groups: NavGroup[];
  quickActions: QuickAction[];
  unread: number;
  switcher: SwitcherProps;
}) {
  const router = useRouter();
  const { theme, setTheme } = useTheme();
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileNav, setMobileNav] = useState(false);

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
    <header className="sticky top-0 z-30 flex h-14 shrink-0 items-center gap-2 border-b border-border bg-background/85 px-3 backdrop-blur sm:px-5">
      <Button variant="ghost" size="icon" className="lg:hidden" aria-label="Open menu" onClick={() => setMobileNav(true)}>
        <Menu />
      </Button>
      <Sheet open={mobileNav} onOpenChange={setMobileNav}>
        <SheetContent title="Menu" side="left" className="w-[260px]">
          <SidebarNav groups={groups} orgName={orgName} switcher={switcher} onNavigate={() => setMobileNav(false)} compactAllowed={false} />
        </SheetContent>
      </Sheet>

      <button
        type="button"
        onClick={() => setPaletteOpen(true)}
        className="flex h-9 w-full max-w-md items-center gap-2 rounded-md border border-border bg-surface px-3 text-[13.5px] text-subtle-foreground shadow-sm hover:border-border-strong"
      >
        <Search className="size-4" />
        <span className="flex-1 text-left">Search…</span>
        <span className="hidden sm:inline">
          <Kbd>Ctrl K</Kbd>
        </span>
      </button>
      <CommandPalette open={paletteOpen} onOpenChange={setPaletteOpen} navItems={groups.flatMap((g) => g.items)} actions={quickActions} />

      <div className="ml-auto flex items-center gap-1">
        {quickActions.length > 0 && (
          <Dropdown>
            <DropdownTrigger asChild>
              <Button size="sm" className="hidden sm:inline-flex">
                <Plus /> New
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
        <NotificationsBell initialUnread={unread} />
        <Dropdown>
          <DropdownTrigger asChild>
            <button type="button" className="ml-1 rounded-full" aria-label="Account menu">
              <Avatar name={user.name} size={30} />
            </button>
          </DropdownTrigger>
          <DropdownContent className="w-60">
            <div className="px-2 py-2">
              <p className="truncate text-[13.5px] font-medium">{user.name}</p>
              <p className="truncate text-[12.5px] text-muted-foreground">{user.email}</p>
              {roleName && <p className="mt-0.5 text-[12px] text-subtle-foreground">{roleName} · {orgName}</p>}
            </div>
            <DropdownSeparator />
            <DropdownItem asChild>
              <Link href="/account">
                <UserRound /> Account & security
              </Link>
            </DropdownItem>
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
