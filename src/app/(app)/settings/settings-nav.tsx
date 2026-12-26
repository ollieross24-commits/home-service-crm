"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

type Item = { href: string; label: string };

const GROUPS: { label: string; items: Item[] }[] = [
  {
    label: "Business",
    items: [
      { href: "/settings", label: "Company" },
      { href: "/settings/hours", label: "Hours & holidays" },
      { href: "/settings/growth", label: "Goals & growth" },
      { href: "/settings/plan", label: "Plan" },
    ],
  },
  {
    label: "Prices and paperwork",
    items: [
      { href: "/settings/pricebook", label: "Price book" },
      { href: "/settings/documents", label: "Invoices & estimates" },
      { href: "/settings/agreements", label: "Agreements" },
      { href: "/settings/taxes", label: "Tax" },
      { href: "/settings/billing", label: "Card payments" },
      { href: "/settings/gift-certificates", label: "Gift certificates" },
    ],
  },
  {
    label: "Day to day",
    items: [
      { href: "/settings/operations", label: "Scheduling & billing" },
      { href: "/settings/customization", label: "Fields & pipeline" },
      { href: "/settings/lead-response", label: "Lead response" },
    ],
  },
  {
    label: "On your website",
    items: [
      { href: "/settings/online-booking", label: "Online booking" },
      { href: "/settings/forms", label: "Website forms" },
      { href: "/settings/web-chat", label: "Website chat" },
      { href: "/settings/quote-form", label: "Quote form & QR" },
    ],
  },
  {
    label: "Connections and data",
    items: [
      { href: "/settings/integrations", label: "Integrations" },
      { href: "/settings/connect-ai", label: "Claude & ChatGPT" },
      { href: "/settings/import", label: "Import data" },
      { href: "/settings/audit", label: "Change history" },
    ],
  },
];

export function SettingsNav({ platform = false, ai = false, main = false }: { platform?: boolean; ai?: boolean; main?: boolean }) {
  const path = usePathname();
  const all = ai ? GROUPS.map((g) => (g.label === "Business" ? { ...g, items: [...g.items, { href: "/settings/ai", label: "Train your AI" }, ...(main ? [{ href: "/settings/main-ai", label: "Your main AI" }] : [])] } : g)) : GROUPS;
  const groups = platform ? [...all, { label: "Squall staff", items: [{ href: "/settings/platform", label: "Squall admin" }] }] : all;
  return (
    // A phone gets one row to swipe through, so the group names only show beside the page on wider screens.
    <nav className="flex shrink-0 gap-1 overflow-x-auto [scrollbar-width:thin] md:sticky md:top-20 md:max-h-[calc(100dvh-6rem)] md:w-52 md:flex-col md:gap-5 md:self-start md:overflow-y-auto md:pb-2" aria-label="Settings">
      {groups.map((g) => (
        <div key={g.label} className="flex shrink-0 gap-1 md:flex-col md:gap-0.5">
          <p className="hidden px-3 pb-1 text-caption font-medium text-subtle-foreground md:block">{g.label}</p>
          {g.items.map((i) => (
            <Link
              key={i.href}
              href={i.href}
              aria-current={path === i.href ? "page" : undefined}
              className={cn(
                "whitespace-nowrap rounded-md px-3 py-1.5 text-body text-muted-foreground hover:bg-surface-2 hover:text-foreground",
                path === i.href && "bg-surface-2 font-medium text-foreground",
              )}
            >
              {i.label}
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
