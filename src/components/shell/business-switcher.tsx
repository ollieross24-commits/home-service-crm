"use client";
import { useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, ChevronsUpDown, Plus } from "lucide-react";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Dropdown, DropdownContent, DropdownItem, DropdownLabel, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { switchBusinessAction } from "@/app/businesses/actions";

export type Business = { id: string; name: string; kind: "vending" | "exterior_cleaning" | "agency"; roleName: string };

const KIND_TEXT = { vending: "Vending", exterior_cleaning: "Service business", agency: "Outbound agency" } as const;

/** The business's initial in its own colour: teal for service, amber for vending. */
export function BusinessMark({ name, kind, size = 32 }: { name: string; kind: Business["kind"]; size?: number }) {
  return (
    <span
      aria-hidden
      className={cn("flex shrink-0 items-center justify-center rounded-md font-bold text-white", kind === "vending" ? "bg-[oklch(0.58_0.14_58)]" : kind === "agency" ? "bg-[oklch(0.48_0.15_285)]" : "bg-[oklch(0.47_0.09_205)]")}
      style={{ width: size, height: size, fontSize: size * 0.42 }}
    >
      {name.slice(0, 1).toUpperCase()}
    </span>
  );
}

export function BusinessSwitcher({ businesses, currentId, collapsed, canAdd, bar }: { businesses: Business[]; currentId: string; collapsed?: boolean; canAdd: boolean; bar?: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const current = businesses.find((b) => b.id === currentId) ?? businesses[0];
  if (!current) return null;
  const go = (id: string) =>
    start(async () => {
      const r = await switchBusinessAction(id);
      if (r && !r.ok) toast.error(r.message);
      router.refresh();
    });
  return (
    <Dropdown>
      <DropdownTrigger asChild>
        <button
          type="button"
          aria-label={`Business: ${current.name}. Switch business`}
          className={cn(
            "flex min-w-0 items-center gap-2.5 rounded-md p-1 text-left",
            bar ? "max-w-[220px] pr-2 hover:bg-surface-2" : "w-full hover:bg-sidebar-active",
            collapsed && "justify-center",
            pending && "opacity-60",
          )}
        >
          <BusinessMark name={current.name} kind={current.kind} size={bar ? 28 : 32} />
          {bar ? (
            <>
              <span className="truncate text-[14.5px] font-semibold tracking-tight">{current.name}</span>
              <ChevronsUpDown className="size-3.5 shrink-0 text-subtle-foreground" />
            </>
          ) : !collapsed && (
            <>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[14px] font-semibold leading-5">{current.name}</span>
                <span className="block truncate text-[11.5px] leading-4 text-muted-foreground">{KIND_TEXT[current.kind]}</span>
              </span>
              <ChevronsUpDown className="size-4 shrink-0 text-subtle-foreground" />
            </>
          )}
        </button>
      </DropdownTrigger>
      <DropdownContent align="start" className="w-64">
        <DropdownLabel>Your businesses</DropdownLabel>
        {businesses.map((b) => (
          <DropdownItem key={b.id} onSelect={() => b.id !== current.id && go(b.id)} className="gap-2.5 py-2">
            <BusinessMark name={b.name} kind={b.kind} size={26} />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium">{b.name}</span>
              <span className="block truncate text-[11.5px] text-muted-foreground">
                {KIND_TEXT[b.kind]}, {b.roleName.toLowerCase()}
              </span>
            </span>
            {b.id === current.id && <Check className="size-4 text-primary" aria-label="Current" />}
          </DropdownItem>
        ))}
        {canAdd && (
          <>
            <DropdownSeparator />
            <DropdownItem onSelect={() => router.push("/businesses/new")} className="gap-2.5">
              <Plus /> Add a business
            </DropdownItem>
          </>
        )}
      </DropdownContent>
    </Dropdown>
  );
}
