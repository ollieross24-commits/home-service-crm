"use client";
import { useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { SidebarNav, type SwitcherProps } from "./sidebar";
import type { NavGroup } from "./nav";

/**
 * Phones and tablets: a slim icon rail down the left that expands over the page to show every section by name.
 * Choosing a page, tapping outside or the minimise button folds it back to the rail.
 */
export function MobileSidebar({ groups, orgName, switcher }: { groups: NavGroup[]; orgName: string; switcher: SwitcherProps }) {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <div className="relative w-[60px] shrink-0 lg:hidden">
      {open && <button type="button" aria-label="Close menu" className="fixed inset-0 z-40 bg-black/30" onClick={() => setOpen(false)} />}
      <div className={cn("absolute inset-y-0 left-0 z-50 border-r border-border", open && "shadow-xl")}>
        <SidebarNav groups={groups} orgName={orgName} switcher={switcher} collapsed={!open} onToggle={() => setOpen((o) => !o)} onNavigate={() => setOpen(false)} />
      </div>
    </div>
  );
}
