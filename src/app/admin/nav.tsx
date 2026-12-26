"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  ["/admin", "Overview"],
  ["/admin/revenue", "Revenue"],
  ["/admin/businesses", "Businesses"],
  ["/admin/people", "People"],
  ["/admin/staff", "Staff"],
  ["/admin/ai", "AI access"],
  ["/admin/activity", "Activity"],
] as const;
/** Only a Squall owner decides who has the AI. */
const OWNER_ONLY = "/admin/ai";

export function AdminNav({ owner }: { owner: boolean }) {
  const path = usePathname();
  return (
    <nav aria-label="Admin" className="mx-auto max-w-6xl overflow-x-auto px-2">
      <ul className="flex gap-1 py-2">
        {TABS.filter(([href]) => owner || href !== OWNER_ONLY).map(([href, label]) => {
          const on = href === "/admin" ? path === href : path.startsWith(href);
          return (
            <li key={href}>
              <Link
                href={href}
                aria-current={on ? "page" : undefined}
                className={cn("block whitespace-nowrap rounded-md px-3 py-1.5 text-body font-medium", on ? "bg-primary-soft text-primary-soft-foreground" : "text-muted-foreground hover:bg-surface-2 hover:text-foreground")}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
