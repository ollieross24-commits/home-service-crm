"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { LayoutGrid, X } from "lucide-react";
import { cn } from "@/lib/utils";
import { NAV_ICONS } from "./icons";
import { navSections, type NavGroup, type NavItem } from "./nav";
import { BusinessSwitcher } from "./business-switcher";
import type { SwitcherProps } from "./sidebar";
import { useSheetDrag } from "@/components/ui/use-sheet-drag";

/** Short names for the bar; everything else keeps its menu name. */
const TAB_LABEL: Record<string, string> = { dashboard: "Home", vending: "Home", outbound: "Home", "outbound-dialer": "Dialer", "outbound-pipeline": "Pipeline", "outbound-prospects": "Prospects", field: "My day", calendar: "Schedule", canvassing: "Map", "vending-machines": "Machines", "vending-routes": "Routes" };
/** What earns a spot on the bar, in order. The first home that's allowed wins; four tabs, then More. */
const HOMES = ["dashboard", "vending", "outbound", "field"];
const PRIORITY = ["outbound-dialer", "outbound-prospects", "outbound-pipeline", "calendar", "inbox", "canvassing", "field", "jobs", "vending-routes", "vending-machines", "leads", "customers", "invoices", "time"];

// A section home (like /vending or /outbound) is active only on itself, not on its sub-pages, which have their own tab.
const HOME_PATHS = new Set(["/vending", "/outbound"]);
const isActive = (pathname: string, href: string) => pathname === href || (!HOME_PATHS.has(href) && pathname.startsWith(href + "/"));

/**
 * Phones and tablets: a floating bar along the bottom with the four places people go most, and More for everything
 * else. More opens a sheet with every section and the business switcher.
 */
export function BottomTabs({ groups, switcher }: { groups: NavGroup[]; switcher: SwitcherProps }) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  // Closing slides the sheet back down the way it came before it unmounts.
  const [closing, setClosing] = useState(false);
  const close = useCallback(() => setClosing(true), []);
  const shut = useCallback(() => {
    setOpen(false);
    setClosing(false);
  }, []);
  const panel = useSheetDrag<HTMLDivElement>(shut, open);
  const all = groups.flatMap((g) => g.items);
  const byKey = new Map(all.map((i) => [i.key, i]));
  const tabs: NavItem[] = [];
  const home = HOMES.map((k) => byKey.get(k)).find(Boolean);
  if (home) tabs.push(home);
  for (const k of PRIORITY) {
    const item = byKey.get(k);
    if (item && tabs.length < 4 && !tabs.includes(item)) tabs.push(item);
  }
  const onTab = tabs.some((t) => isActive(pathname, t.href));

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, close]);
  // A page change (from the sheet or anywhere else) closes it. Adjusted during render, once per path.
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    if (open) setOpen(false);
    if (closing) setClosing(false);
  }

  return (
    <>
      <nav aria-label="Main" className="tabbar fixed inset-x-3 bottom-[max(env(safe-area-inset-bottom),12px)] z-40 mx-auto flex max-w-md items-stretch gap-1 rounded-full p-1.5 lg:hidden">
        {tabs.map((t) => {
          const Icon = NAV_ICONS[t.icon];
          const active = isActive(pathname, t.href);
          return (
            <Link key={t.key} href={t.href} aria-current={active ? "page" : undefined} className={cn("tab-item", active && "tab-item-active")}>
              {Icon && <Icon className="size-[21px]" aria-hidden strokeWidth={active ? 2.3 : 1.9} />}
              <span>{TAB_LABEL[t.key] ?? t.label}</span>
            </Link>
          );
        })}
        <button type="button" onClick={() => { setClosing(false); setOpen(true); }} aria-expanded={open} aria-haspopup="dialog" className={cn("tab-item", (open || !onTab) && "tab-item-active")}>
          <LayoutGrid className="size-[21px]" aria-hidden strokeWidth={open || !onTab ? 2.3 : 1.9} />
          <span>More</span>
        </button>
      </nav>

      {open && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="All sections">
          <button type="button" aria-label="Close" tabIndex={-1} data-closing={closing || undefined} className="sheet-scrim absolute inset-0" onClick={close} />
          <div
            ref={panel}
            data-closing={closing || undefined}
            onAnimationEnd={(e) => e.target === e.currentTarget && closing && shut()}
            className="sheet-panel absolute inset-x-0 bottom-0 max-h-[86dvh] overflow-y-auto rounded-t-[28px] border-t border-border bg-surface px-4 pb-[max(env(safe-area-inset-bottom),20px)] pt-2"
          >
            <div data-sheet-handle className="-mx-4 -mt-2 touch-none select-none px-4 pb-3 pt-2" aria-hidden>
              <div className="mx-auto h-1.5 w-10 rounded-full bg-border" />
            </div>
            <div data-sheet-handle className="mb-4 flex touch-none select-none items-center gap-2">
              <div className="min-w-0 flex-1">
                <BusinessSwitcher businesses={switcher.businesses} currentId={switcher.currentId} canAdd={switcher.canAdd} bar />
              </div>
              <button type="button" onClick={close} className="grid size-11 place-items-center rounded-full bg-surface-2 text-muted-foreground hover:text-foreground" aria-label="Close">
                <X className="size-5" aria-hidden />
              </button>
            </div>
            {groups.map((g) => (
              <section key={g.key} className="mb-5">
                <h2 className="mb-2 px-1 text-small font-medium text-muted-foreground">{g.label}</h2>
                {navSections(g.items).map((s) => (
                  <div key={s.label} className="mb-3 last:mb-0">
                    {s.label && <h3 className="mb-1.5 px-1 text-caption text-muted-foreground">{s.label}</h3>}
                    <ul aria-label={s.label ?? g.label} className="grid grid-cols-3 gap-2">
                      {s.items.map((i) => {
                        const Icon = NAV_ICONS[i.icon];
                        const active = isActive(pathname, i.href);
                        return (
                          <li key={i.key}>
                            <Link
                              href={i.href}
                              onClick={() => setOpen(false)}
                              aria-current={active ? "page" : undefined}
                              className={cn("flex h-[84px] flex-col items-center justify-center gap-2 rounded-2xl px-1 text-center text-small font-medium leading-tight transition-colors", active ? "bg-primary-soft text-primary-soft-foreground" : "bg-surface-2/70 hover:bg-surface-2")}
                            >
                              {Icon && <Icon className={cn("size-[22px]", active ? "text-primary" : "text-muted-foreground")} aria-hidden />}
                              {i.label}
                            </Link>
                          </li>
                        );
                      })}
                    </ul>
                  </div>
                ))}
              </section>
            ))}
          </div>
        </div>
      )}
    </>
  );
}
