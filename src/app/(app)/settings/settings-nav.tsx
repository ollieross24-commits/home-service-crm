"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [
  { href: "/settings", label: "Company" },
  { href: "/settings/plan", label: "Plan" },
  { href: "/settings/pricebook", label: "Price book" },
  { href: "/settings/customization", label: "Fields & pipeline" },
  { href: "/settings/agreements", label: "Agreements" },
  { href: "/settings/hours", label: "Hours & holidays" },
  { href: "/settings/operations", label: "Scheduling & billing" },
  { href: "/settings/online-booking", label: "Online booking" },
  { href: "/settings/lead-response", label: "Lead response" },
  { href: "/settings/documents", label: "Invoices & estimates" },
  { href: "/settings/forms", label: "Website forms" },
  { href: "/settings/web-chat", label: "Website chat" },
  { href: "/settings/quote-form", label: "Quote form & QR" },
  { href: "/settings/taxes", label: "Tax" },
  { href: "/settings/gift-certificates", label: "Gift certificates" },
  { href: "/settings/growth", label: "Goals & growth" },
  { href: "/settings/billing", label: "Card payments" },
  { href: "/settings/integrations", label: "Integrations" },
  { href: "/settings/connect-ai", label: "Claude & ChatGPT" },
  { href: "/settings/import", label: "Import data" },
  { href: "/settings/audit", label: "Change history" },
];

export function SettingsNav({ platform = false }: { platform?: boolean }) {
  const path = usePathname();
  const items = platform ? [...ITEMS, { href: "/settings/platform", label: "Squall admin" }] : ITEMS;
  return (
    <nav className="flex shrink-0 gap-1 overflow-x-auto md:sticky md:top-20 md:max-h-[calc(100dvh-6rem)] md:w-52 md:flex-col md:self-start md:overflow-y-auto" aria-label="Settings">
      {items.map((i) => (
        <Link
          key={i.href}
          href={i.href}
          className={cn(
            "whitespace-nowrap rounded-md px-3 py-1.5 text-[13.5px] text-muted-foreground hover:bg-surface-2 hover:text-foreground",
            path === i.href && "bg-surface-2 font-medium text-foreground",
          )}
        >
          {i.label}
        </Link>
      ))}
    </nav>
  );
}
