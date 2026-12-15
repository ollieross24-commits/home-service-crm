"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { Check, ChevronsUpDown, Loader2, Search, UserPlus } from "lucide-react";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/switch";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { quickCreateCustomerAction, searchCustomersAction } from "@/app/(app)/crm-actions";
import { AddressField, emptyAddress, type AddressValue } from "./address-field";

export type CustomerOption = { id: string; name: string; email: string | null; phone: string | null; address: string | null };

export function CustomerPicker({ value, onChange, invalid }: { value: CustomerOption | null; onChange: (c: CustomerOption | null) => void; invalid?: boolean }) {
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [opts, setOpts] = useState<CustomerOption[]>([]);
  const [pending, start] = useTransition();
  const reqId = useRef(0);
  const [making, setMaking] = useState(false);
  const [draft, setDraft] = useState({ name: "", phone: "", email: "" });
  const [addr, setAddr] = useState<AddressValue>(emptyAddress());
  const [errs, setErrs] = useState<Record<string, string[]>>({});
  const [dup, setDup] = useState<string | null>(null);
  const [saving, startSave] = useTransition();

  const openCreate = () => {
    setDraft({ name: q.trim(), phone: "", email: "" });
    setAddr(emptyAddress());
    setErrs({});
    setDup(null);
    setOpen(false);
    setMaking(true);
  };
  const create = () =>
    startSave(async () => {
      if (!draft.name.trim()) {
        setErrs({ name: ["Enter their name"] });
        return;
      }
      const c = await quickCreateCustomerAction({ name: draft.name, phone: draft.phone, email: draft.email, address: addr.line1.trim() ? addr : null, allowDuplicate: !!dup });
      if (!c.ok) {
        if (c.duplicate) setDup(c.message);
        else toast.error(c.message);
        setErrs(Object.fromEntries(Object.entries(c.fieldErrors ?? {}).map(([k, v]) => [k.replace(/^address\./, ""), v as string[]])));
        return;
      }
      onChange(c.customer);
      setMaking(false);
      toast.success(`${c.customer.name} added`);
    });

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
    <>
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
          {opts.length === 0 && !pending && <li className="px-3 pt-6 pb-2 text-center text-[13px] text-muted-foreground">No customers found</li>}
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
        <div className="border-t border-border p-1">
          <button type="button" onClick={openCreate} className="flex w-full items-center gap-2 rounded px-2.5 py-2 text-left text-[13.5px] font-medium text-primary hover:bg-surface-2">
            <UserPlus className="size-4" />
            {q.trim() ? `Create customer "${q.trim()}"` : "Create a new customer"}
          </button>
        </div>
      </PopoverContent>
    </Popover>
    <Dialog open={making} onOpenChange={setMaking}>
      <DialogContent title="New customer" description="They're added to this document as soon as you save.">
        <DialogBody>
          <Field label="Name" htmlFor="cp-name" error={errs.name ?? errs.firstName} required>
            <Input id="cp-name" autoFocus value={draft.name} onChange={(e) => setDraft((d) => ({ ...d, name: e.target.value }))} placeholder="First and last name" />
          </Field>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Phone" htmlFor="cp-phone" error={errs.phone}>
              <Input id="cp-phone" type="tel" value={draft.phone} onChange={(e) => setDraft((d) => ({ ...d, phone: e.target.value }))} />
            </Field>
            <Field label="Email" htmlFor="cp-email" error={errs.email}>
              <Input id="cp-email" type="email" value={draft.email} onChange={(e) => setDraft((d) => ({ ...d, email: e.target.value }))} />
            </Field>
          </div>
          <AddressField label="Address" value={addr} onChange={setAddr} error={errs.line1} />
          {dup && <Alert tone="warning">{dup} Tap Add customer again to create them anyway.</Alert>}
        </DialogBody>
        <DialogFooter>
          <Button type="button" variant="secondary" onClick={() => setMaking(false)}>
            Cancel
          </Button>
          <Button type="button" disabled={saving} onClick={create}>
            {saving ? <Loader2 className="animate-spin" /> : <UserPlus />} Add customer
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
    </>
  );
}
