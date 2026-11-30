"use client";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import { Input } from "./input";
import { cn } from "@/lib/utils";

/** Debounced search box that writes ?q= to the URL (server components re-render with results). */
export function UrlSearchInput({ placeholder = "Search…", className, param = "q" }: { placeholder?: string; className?: string; param?: string }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const [v, setV] = useState(sp.get(param) ?? "");
  useEffect(() => {
    const t = setTimeout(() => {
      if ((sp.get(param) ?? "") === v) return;
      const next = new URLSearchParams(sp.toString());
      if (v) next.set(param, v);
      else next.delete(param);
      next.delete("page");
      router.replace(`${path}?${next.toString()}`);
    }, 250);
    return () => clearTimeout(t);
  }, [v, sp, path, router, param]);
  return (
    <div className={cn("relative", className)}>
      <Search className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" />
      <Input value={v} onChange={(e) => setV(e.target.value)} placeholder={placeholder} className="pl-8" aria-label={placeholder} />
    </div>
  );
}

export function UrlSelect({ param, options, className, label }: { param: string; options: { value: string; label: string }[]; className?: string; label: string }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  return (
    <select
      aria-label={label}
      value={sp.get(param) ?? ""}
      onChange={(e) => {
        const next = new URLSearchParams(sp.toString());
        if (e.target.value) next.set(param, e.target.value);
        else next.delete(param);
        next.delete("page");
        router.replace(`${path}?${next.toString()}`);
      }}
      className={cn("h-9 rounded-md border border-border-strong bg-surface px-2.5 text-[13.5px] shadow-sm", className)}
    >
      {options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      ))}
    </select>
  );
}
