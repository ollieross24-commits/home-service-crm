"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { Check, ChevronsUpDown, Loader2, Search } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { searchCustomersAction } from "@/app/(app)/crm-actions";

export type CustomerOption = { id: string; name: string; email: string | null; phone: string | null; address: string | null };

export function CustomerPicker({ value, onChange, invalid }: { value: CustomerOption | null; onChange: (c: CustomerOption | null) => void; invalid?: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [opts, setOpts] = useState<CustomerOption[]>([]);
  const [pending, start] = useTransition();
  const reqId = useRef(0);

  useEffect(() => {
    if (!open) return;
    const id = ++reqId.current;
    const t = setTimeout(() => start(async () => {
      const res = await searchCustomersAction(q);
      if (id === reqId.current) setOpts(res);
    }), 150);
    return () => clearTimeout(t);
  }, [q, open]);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          aria-invalid={invalid || undefined}
          className="flex h-9 w-full items-center justify-between rounded-md border border-border-strong bg-surface px-3 text-left text-[14px] shadow-sm aria-[invalid=true]:border-danger"
        >
          {value ? (
            <span className="truncate">
              {value.name}
              {value.address && <span className="ml-2 text-muted-foreground">{value.address}</span>}
            </span>
          ) : (
            <span className="text-subtle-foreground">Choose a customer…</span>
          )}
          <ChevronsUpDown className="size-4 text-muted-foreground" />
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-[min(92vw,420px)] p-0">
        <div className="flex items-center gap-2 border-b border-border px-3">
          <Search className="size-4 text-muted-foreground" />
          <input autoFocus value={q} onChange={(e) => setQ(e.target.value)} placeholder="Name, phone or email" className="h-10 flex-1 bg-transparent outline-none" aria-label="Search customers" />
          {pending && <Loader2 className="size-4 animate-spin text-muted-foreground" />}
        </div>
        <ul className="max-h-72 overflow-y-auto p-1" role="listbox">
          {opts.length === 0 && !pending && <li className="px-3 py-6 text-center text-[13px] text-muted-foreground">No customers found</li>}
          {opts.map((o) => (
            <li key={o.id}>
              <button
                type="button"
                role="option"
                aria-selected={value?.id === o.id}
                onClick={() => {
                  onChange(o);
                  setOpen(false);
                }}
                className="flex w-full items-start gap-2 rounded px-2.5 py-2 text-left hover:bg-surface-2"
              >
                <Check className={cn("mt-0.5 size-4 text-primary", value?.id === o.id ? "opacity-100" : "opacity-0")} />
                <span className="min-w-0">
                  <span className="block truncate text-[13.5px] font-medium">{o.name}</span>
                  <span className="block truncate text-[12.5px] text-muted-foreground">{[o.address, o.phone, o.email].filter(Boolean).join(" · ") || "No contact info"}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </PopoverContent>
    </Popover>
  );
}
