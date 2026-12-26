"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { NavigationMenu } from "radix-ui";
import { ArrowUpRight, ChevronDown, Plus } from "lucide-react";
import { cn } from "@/lib/utils";
import { NAV_ICONS } from "./icons";
import { navSections, type NavGroup, type NavItem } from "./nav";
import type { QuickAction } from "./topbar";

function isActive(pathname: string, href: string) {
  return href === "/dashboard" || href === "/vending" || href === "/outbound"
    ? pathname === href
    : pathname === href || pathname.startsWith(href + "/");
}

/**
 * Desktop menu across the top. "Overview" pages are plain links; every other group opens a panel with its pages on
 * the left and, on the right, things you can create from that area and the settings that shape it. A long group is
 * split into sections that sit side by side.
 */
export function TopNav({
  groups,
  quickActions,
}: {
  groups: NavGroup[];
  quickActions: (QuickAction & { module?: string })[];
}) {
  const pathname = usePathname();
  // People with only a handful of pages (crew, sales reps) get them as plain links: no menus to open.
  const all = groups.filter((g) => g.key !== "system").flatMap((g) => g.items);
  const flat = all.length <= 9;
  // A vending-only business lives in its vending pages, so those sit in the bar instead of a menu.
  const vendingOnly = !all.some((i) => i.industry === "service");
  const isPinned = (g: NavGroup) =>
    g.pinned || (vendingOnly && g.key === "vending");
  const pinned = flat ? all : groups.filter(isPinned).flatMap((g) => g.items);
  const menus = flat
    ? []
    : groups.filter((g) => !isPinned(g) && g.key !== "system");

  const { root, list, fit } = useFit();
  const total = pinned.length + menus.length;
  const shown = Math.min(fit ?? total, total);
  const pinnedShown = pinned.slice(0, shown);
  const menusShown = menus.slice(0, Math.max(0, shown - pinned.length));
  // Whatever has no room in the bar moves to one "More" menu, so nothing is ever pushed off the screen.
  const rest: { key: string; label: string | null; items: NavItem[] }[] = [
    ...(pinned.length > shown ? [{ key: "pinned", label: null, items: pinned.slice(shown) }] : []),
    ...menus.slice(menusShown.length).flatMap((g) =>
      navSections(g.items).map((s) => ({ key: `${g.key}-${s.label}`, label: s.label ? `${g.label}: ${s.label.toLowerCase()}` : g.label, items: s.items })),
    ),
  ];

  return (
    <NavigationMenu.Root
      ref={root}
      className={cn("relative hidden min-w-0 flex-1 lg:block", fit === null && "overflow-x-clip")}
      delayDuration={80}
    >
      <NavigationMenu.List ref={list} className="flex items-center gap-0.5">
        {pinnedShown.map((item) => (
          <NavigationMenu.Item key={item.key}>
            <NavigationMenu.Link asChild active={isActive(pathname, item.href)}>
              <Link href={item.href} className="topnav-tab">
                {item.label}
              </Link>
            </NavigationMenu.Link>
          </NavigationMenu.Item>
        ))}
        {menusShown.map((g) => {
          const active = g.items.some((i) => isActive(pathname, i.href));
          const keys = new Set(g.items.map((i) => i.key));
          const create = quickActions.filter(
            (a) => a.module && keys.has(a.module),
          );
          const sections = navSections(g.items);
          const split = sections.length > 1;
          return (
            <NavigationMenu.Item key={g.key} value={g.key} className="relative">
              <NavigationMenu.Trigger
                className="topnav-tab group"
                data-current={active || undefined}
              >
                {g.label}
                <ChevronDown
                  className="size-3.5 opacity-60 transition-transform duration-200 group-data-[state=open]:rotate-180"
                  aria-hidden
                />
              </NavigationMenu.Trigger>
              <NavigationMenu.Content className="absolute left-0 top-full z-50 pt-2">
                <Panel width={split ? "w-max" : create.length > 0 || (g.setup?.length ?? 0) > 0 ? "w-[640px]" : "w-[380px]"}>
                  <div
                    className={cn(
                      "grid gap-1 p-2",
                      (create.length > 0 || (g.setup?.length ?? 0) > 0) &&
                        "grid-cols-[minmax(0,1fr)_200px]",
                    )}
                  >
                    {split ? (
                      <div className="flex gap-2">
                        {sections.map((s) => (
                          <MenuSection key={s.label} label={s.label} items={s.items} pathname={pathname} />
                        ))}
                      </div>
                    ) : (
                      <ul className="space-y-0.5">
                        {g.items.map((item) => (
                          <PanelLink
                            key={item.key}
                            item={item}
                            active={isActive(pathname, item.href)}
                          />
                        ))}
                      </ul>
                    )}
                    {(create.length > 0 || (g.setup?.length ?? 0) > 0) && (
                      <div className="space-y-4 rounded-lg bg-surface-2/70 p-3">
                        {create.length > 0 && (
                          <div>
                            <p className="mb-1 text-caption font-medium text-muted-foreground">
                              Create
                            </p>
                            {create.map((a) => (
                              <NavigationMenu.Link asChild key={a.href}>
                                <Link
                                  href={a.href}
                                  className="flex items-center gap-2 rounded-md px-1.5 py-1.5 text-body hover:bg-surface hover:text-primary"
                                >
                                  <Plus
                                    className="size-3.5 text-primary"
                                    aria-hidden
                                  />
                                  {a.label}
                                </Link>
                              </NavigationMenu.Link>
                            ))}
                          </div>
                        )}
                        {(g.setup?.length ?? 0) > 0 && (
                          <div>
                            <p className="mb-1 text-caption font-medium text-muted-foreground">
                              Set up
                            </p>
                            {g.setup!.map((s) => (
                              <NavigationMenu.Link asChild key={s.href}>
                                <Link
                                  href={s.href}
                                  className="flex items-center justify-between gap-2 rounded-md px-1.5 py-1.5 text-body hover:bg-surface hover:text-primary"
                                >
                                  {s.label}
                                  <ArrowUpRight
                                    className="size-3.5 opacity-50"
                                    aria-hidden
                                  />
                                </Link>
                              </NavigationMenu.Link>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                </Panel>
              </NavigationMenu.Content>
            </NavigationMenu.Item>
          );
        })}
        {rest.length > 0 && (
          <NavigationMenu.Item value="more" className="relative">
            <NavigationMenu.Trigger
              aria-label="More sections"
              className="topnav-tab group"
              data-current={rest.some((r) => r.items.some((i) => isActive(pathname, i.href))) || undefined}
            >
              More
              <ChevronDown className="size-3.5 opacity-60 transition-transform duration-200 group-data-[state=open]:rotate-180" aria-hidden />
            </NavigationMenu.Trigger>
            <NavigationMenu.Content className="absolute left-0 top-full z-50 pt-2">
              <Panel width={rest.length > 1 ? "w-[640px]" : "w-[380px]"}>
                <div className={cn("gap-x-2 p-2", rest.length > 1 && "columns-2")}>
                  {rest.map((r) => (
                    <div key={r.key} className="mb-3 break-inside-avoid last:mb-0">
                      <MenuSection label={r.label} items={r.items} pathname={pathname} />
                    </div>
                  ))}
                </div>
              </Panel>
            </NavigationMenu.Content>
          </NavigationMenu.Item>
        )}
      </NavigationMenu.List>
    </NavigationMenu.Root>
  );
}

const MORE_WIDTH = 84;

/** How many tabs fit in the bar. `null` until they have been measured, while all of them are drawn. */
function useFit() {
  const root = useRef<HTMLElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const widths = useRef<number[]>([]);
  const [fit, setFit] = useState<number | null>(null);

  const place = useCallback(() => {
    const room = root.current?.clientWidth ?? 0;
    if (!room || !list.current) return;
    if (!widths.current.length) widths.current = [...list.current.children].map((c) => (c as HTMLElement).offsetWidth + 2);
    const w = widths.current;
    const all = w.reduce((a, b) => a + b, 0);
    if (all <= room) return setFit(w.length);
    let used = MORE_WIDTH;
    let n = 0;
    while (n < w.length && used + w[n] <= room) used += w[n++];
    setFit(n);
  }, []);

  useLayoutEffect(() => {
    if (fit === null) place();
  }, [fit, place]);

  useEffect(() => {
    const el = root.current;
    if (!el) return;
    const seen = new ResizeObserver(place);
    seen.observe(el);
    // The tabs get their real widths once the typeface is in.
    let live = true;
    if (document.fonts.status !== "loaded")
      document.fonts.ready.then(() => {
        if (!live) return;
        widths.current = [];
        setFit(null);
      });
    return () => {
      live = false;
      seen.disconnect();
    };
  }, [place]);

  return { root, list, fit };
}

/**
 * The open menu, sitting right under its own tab. Slides left just enough if it would run off the screen, and scrolls
 * when the window is too short for it (8rem: the trial line, the top bar and a margin at the bottom).
 */
function Panel({ width, children }: { width: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    el.style.translate = "";
    const over = el.getBoundingClientRect().right - (window.innerWidth - 16);
    if (over > 0) el.style.translate = `-${Math.ceil(over)}px 0`;
  }, []);
  return (
    <div
      ref={ref}
      className={cn("topnav-panel max-h-[calc(100dvh-8rem)] max-w-[calc(100vw-2rem)] overflow-y-auto overscroll-contain rounded-[0.9rem] border border-border bg-surface shadow-[var(--shadow-lg)]", width)}
    >
      {children}
    </div>
  );
}

/** Pages under one heading, names only. */
function MenuSection({ label, items, pathname }: { label: string | null; items: NavItem[]; pathname: string }) {
  const id = useId();
  return (
    <div className="min-w-0">
      {label && <p id={id} className="px-2.5 pb-1 pt-2 text-caption font-medium text-muted-foreground">{label}</p>}
      <ul aria-labelledby={label ? id : undefined}>
        {items.map((item) => (
          <PanelLink key={item.key} item={item} active={isActive(pathname, item.href)} compact />
        ))}
      </ul>
    </div>
  );
}

function PanelLink({ item, active, compact }: { item: NavItem; active: boolean; compact?: boolean }) {
  const Icon = NAV_ICONS[item.icon];
  return (
    <li>
      <NavigationMenu.Link asChild active={active}>
        <Link
          href={item.href}
          className={cn("group/link flex gap-3 rounded-lg px-2.5 hover:bg-surface-2 data-[active]:bg-primary-soft/60", compact ? "items-center py-1.5" : "items-start py-2")}
        >
          <span className={cn("flex size-8 shrink-0 items-center justify-center rounded-md bg-surface-2 text-muted-foreground group-hover/link:bg-primary-soft group-hover/link:text-primary group-data-[active]/link:text-primary", !compact && "mt-0.5")}>
            {Icon && <Icon className="size-4" aria-hidden />}
          </span>
          <span className="min-w-0">
            <span className="block text-body font-medium leading-5">
              {item.label}
            </span>
            {!compact && <span className="block text-small leading-5 text-muted-foreground">{item.description}</span>}
          </span>
        </Link>
      </NavigationMenu.Link>
    </li>
  );
}
