"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Dialog as D } from "radix-ui";
import { CornerDownLeft, Loader2, Search } from "lucide-react";
import { cn } from "@/lib/utils";
import { searchAction } from "@/app/(app)/shell-actions";
import type { NavItem } from "./nav";
import { NAV_ICONS } from "./icons";

type Item = { id: string; group: string; title: string; subtitle?: string; href: string; icon?: string };

export function CommandPalette({ open, onOpenChange, navItems, actions }: { open: boolean; onOpenChange: (o: boolean) => void; navItems: NavItem[]; actions: { label: string; href: string }[] }) {
  const router = useRouter();
  const [q, setQ] = useState("");
  const [remote, setRemote] = useState<Item[]>([]);
  const [active, setActive] = useState(0);
  const [pending, start] = useTransition();
  const listRef = useRef<HTMLDivElement>(null);

  const setOpen = (o: boolean) => {
    if (!o) {
      setQ("");
      setRemote([]);
      setActive(0);
    }
    onOpenChange(o);
  };

  useEffect(() => {
    if (q.trim().length < 2) return;
    const t = setTimeout(() => {
      start(async () => {
        const res = await searchAction(q);
        setRemote(res.map((r) => ({ id: `${r.type}-${r.id}`, group: r.type, title: r.title, subtitle: r.subtitle, href: r.href })));
      });
    }, 180);
    return () => clearTimeout(t);
  }, [q]);

  const items = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const nav: Item[] = navItems
      .filter((n) => !needle || n.label.toLowerCase().includes(needle))
      .map((n) => ({ id: `nav-${n.key}`, group: "Go to", title: n.label, href: n.href, icon: n.icon }));
    const acts: Item[] = actions
      .filter((a) => !needle || a.label.toLowerCase().includes(needle))
      .map((a) => ({ id: `act-${a.href}`, group: "Create", title: a.label, href: a.href }));
    return [...(needle.length >= 2 ? remote : []), ...acts, ...nav];
  }, [q, navItems, actions, remote]);

  const go = (it: Item) => {
    setOpen(false);
    router.push(it.href);
  };

  let lastGroup = "";
  return (
    <D.Root open={open} onOpenChange={setOpen}>
      <D.Portal>
        <D.Overlay className="fixed inset-0 z-50 bg-black/40" />
        <D.Content className="fixed left-1/2 top-[12vh] z-50 w-[calc(100%-2rem)] max-w-xl -translate-x-1/2 overflow-hidden rounded-lg border border-border bg-surface shadow-lg focus:outline-none">
          <D.Title className="sr-only">Search</D.Title>
          <D.Description className="sr-only">Search customers, jobs and pages</D.Description>
          <div className="flex items-center gap-2 border-b border-border px-3">
            <Search className="size-4 text-muted-foreground" />
            <input
              autoFocus
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setActive(0);
              }}
              onKeyDown={(e) => {
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((a) => Math.min(a + 1, items.length - 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => Math.max(a - 1, 0));
                } else if (e.key === "Enter" && items[active]) {
                  e.preventDefault();
                  go(items[active]);
                }
              }}
              placeholder="Search or jump to…"
              className="h-12 flex-1 bg-transparent text-[15px] outline-none placeholder:text-subtle-foreground"
              aria-label="Search"
            />
            {pending && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
          </div>
          <div ref={listRef} className="max-h-[50vh] overflow-y-auto p-1.5" role="listbox">
            {items.length === 0 && <p className="px-3 py-8 text-center text-[13px] text-muted-foreground">No results</p>}
            {items.map((it, i) => {
              const header = it.group !== lastGroup ? it.group : null;
              lastGroup = it.group;
              const Icon = it.icon ? NAV_ICONS[it.icon] : null;
              return (
                <div key={it.id}>
                  {header && <p className="px-2.5 pb-1 pt-2 text-[11.5px] font-semibold uppercase tracking-wider text-subtle-foreground">{header}</p>}
                  <button
                    type="button"
                    role="option"
                    aria-selected={i === active}
                    onMouseEnter={() => setActive(i)}
                    onClick={() => go(it)}
                    className={cn("flex w-full items-center gap-2.5 rounded-md px-2.5 py-2 text-left text-[13.5px]", i === active && "bg-surface-2")}
                  >
                    {Icon && <Icon className="size-4 text-muted-foreground" />}
                    <span className="flex-1 truncate">
                      {it.title}
                      {it.subtitle && <span className="ml-2 text-muted-foreground">{it.subtitle}</span>}
                    </span>
                    {i === active && <CornerDownLeft className="size-3.5 text-muted-foreground" />}
                  </button>
                </div>
              );
            })}
          </div>
        </D.Content>
      </D.Portal>
    </D.Root>
  );
}
