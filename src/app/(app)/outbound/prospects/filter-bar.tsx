"use client";
import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { ListFilter, Plus, Trash2, X } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { BASE_FIELDS, OPS, customKind, type FilterField, type ProspectRule } from "@/lib/outbound-filters";
import { cn } from "@/lib/utils";
import { deleteViewAction, saveViewAction } from "../crm-actions";
import { useRun } from "@/lib/use-run";

type Named = { id: string; name: string };
export type FieldDef = { id: string; key: string; label: string; type: string; options: string[] };

export function filterFields(lists: Named[], owners: Named[], fields: FieldDef[]): FilterField[] {
  const opts = (rows: Named[]) => rows.map((r) => ({ value: r.id, label: r.name }));
  return [
    ...BASE_FIELDS.map((f) => (f.key === "listId" ? { ...f, options: opts(lists) } : f.key === "ownerId" ? { ...f, options: opts(owners) } : f)),
    ...fields.map((f) => ({ key: `custom.${f.key}`, label: f.label, kind: customKind(f.type), options: f.options.map((o) => ({ value: o, label: o })) })),
  ];
}

/** Smart lists as tabs, and the rules behind the one that's open. */
export function FilterBar({ views, rules, viewId, lists, owners, fields, tags, canEdit }: { views: { id: string; name: string; count: number; rules: ProspectRule[] }[]; rules: ProspectRule[]; viewId: string | null; lists: Named[]; owners: Named[]; fields: FieldDef[]; tags: string[]; canEdit: boolean }) {
  const router = useRouter();
  const path = usePathname();
  const sp = useSearchParams();
  const { pending, run } = useRun();
  const [open, setOpen] = useState(rules.length > 0 && !viewId);
  const [draft, setDraft] = useState<ProspectRule[]>(rules);
  const [name, setName] = useState("");
  const all = filterFields(lists, owners, fields);
  const field = (key: string) => all.find((f) => f.key === key) ?? all[0];
  const needs = (r: ProspectRule) => OPS[field(r.field).kind].find((o) => o.value === r.op)?.needs ?? true;
  const ready = draft.filter((r) => !needs(r) || r.value.trim());
  const view = views.find((v) => v.id === viewId);

  const go = (next: ProspectRule[], view?: string) => {
    const n = new URLSearchParams(sp.toString());
    for (const k of ["f", "view", "page"]) n.delete(k);
    if (view) n.set("view", view);
    else if (next.length) n.set("f", JSON.stringify(next));
    router.replace(`${path}?${n}`);
  };
  const set = (i: number, p: Partial<ProspectRule>) => setDraft((d) => d.map((r, j) => (j === i ? { ...r, ...p } : r)));
  const tab = (on: boolean) => cn("-mb-px inline-flex shrink-0 items-center gap-1.5 border-b-2 px-3 py-2 text-[13.5px] font-medium", on ? "border-primary text-foreground" : "border-transparent text-muted-foreground hover:text-foreground");

  return (
    <div className="mb-3">
      <div className="flex items-end gap-2 border-b border-border">
        <nav aria-label="Smart lists" className="flex min-w-0 flex-1 overflow-x-auto">
          <Link href={path} aria-current={!viewId && !rules.length ? "page" : undefined} className={tab(!viewId && !rules.length)}>
            Everyone
          </Link>
          {views.map((v) => (
            <Link key={v.id} href={`${path}?view=${v.id}`} aria-current={v.id === viewId ? "page" : undefined} className={tab(v.id === viewId)}>
              {v.name} <span className="font-normal tabular-nums text-muted-foreground">{v.count}</span>
            </Link>
          ))}
        </nav>
        <Button variant={open ? "subtle" : "ghost"} size="sm" className="mb-1" aria-expanded={open} onClick={() => { if (!open && !draft.length) setDraft([{ field: "stage", op: "is", value: "" }]); setOpen(!open); }}>
          <ListFilter /> Filter{rules.length ? ` (${rules.length})` : ""}
        </Button>
      </div>
      {open && (
        <div className="space-y-2 border-b border-border bg-surface-2/50 px-3 py-3 sm:px-4">
          {draft.map((r, i) => {
            const f = field(r.field);
            const ops = OPS[f.kind];
            return (
              <div key={i} className="grid grid-cols-[1fr_1fr_auto] items-center gap-2 sm:grid-cols-[200px_180px_minmax(0,260px)_auto]">
                <Select aria-label="Filter by" value={r.field} onChange={(e) => set(i, { field: e.target.value, op: OPS[field(e.target.value).kind][0].value, value: "" })}>
                  {all.map((x) => (
                    <option key={x.key} value={x.key}>
                      {x.label}
                    </option>
                  ))}
                </Select>
                <Select aria-label="Condition" value={r.op} onChange={(e) => set(i, { op: e.target.value })}>
                  {ops.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </Select>
                <div className="col-span-2 row-start-2 sm:col-span-1 sm:row-start-auto">
                  {needs(r) &&
                    (f.kind === "choice" || f.kind === "tags" ? (
                      <Select aria-label="Value" value={r.value} onChange={(e) => set(i, { value: e.target.value })}>
                        <option value="">Choose</option>
                        {(f.kind === "tags" ? tags.map((t) => ({ value: t, label: t })) : f.options ?? []).map((o) => (
                          <option key={o.value} value={o.value}>
                            {o.label}
                          </option>
                        ))}
                      </Select>
                    ) : (
                      <Input aria-label="Value" inputMode={f.kind === "text" ? undefined : "numeric"} value={r.value} onChange={(e) => set(i, { value: e.target.value })} placeholder={f.kind === "days" ? "Days" : ""} onKeyDown={(e) => e.key === "Enter" && go(ready)} />
                    ))}
                </div>
                <Button variant="ghost" size="icon-sm" aria-label={`Remove the ${f.label} filter`} onClick={() => setDraft((d) => d.filter((_, j) => j !== i))}>
                  <X />
                </Button>
              </div>
            );
          })}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            <Button variant="ghost" size="sm" disabled={draft.length >= 12} onClick={() => setDraft((d) => [...d, { field: "tags", op: "has", value: "" }])}>
              <Plus /> Add filter
            </Button>
            <Button size="sm" onClick={() => go(ready)} disabled={!ready.length && !rules.length}>
              Show matches
            </Button>
            {canEdit && ready.length > 0 && (
              <form
                className="flex items-center gap-2 sm:ml-auto"
                onSubmit={(e) => {
                  e.preventDefault();
                  run(() => saveViewAction({ id: view && !name ? view.id : undefined, name: name || view?.name || "", rules: ready }), (r) => { setName(""); setOpen(false); go([], (r.data as { id: string }).id); });
                }}
              >
                <Input aria-label="Smart list name" value={name} onChange={(e) => setName(e.target.value)} placeholder={view ? view.name : "Name this smart list"} className="h-8 w-44" />
                <Button type="submit" size="sm" variant="secondary" loading={pending} disabled={!name.trim() && !view}>
                  {view && !name ? "Update" : "Save"}
                </Button>
                {view && (
                  <Button type="button" size="sm" variant="danger-ghost" disabled={pending} onClick={() => run(() => deleteViewAction(view.id), () => router.replace(path))}>
                    <Trash2 /> Delete
                  </Button>
                )}
              </form>
            )}
          </div>
        </div>
      )}
      {rules.length > 0 && !open && (
        <p className="px-1 pt-2 text-[12.5px] text-muted-foreground">
          {rules.map((r) => {
            const f = field(r.field);
            const o = OPS[f.kind].find((x) => x.value === r.op);
            return `${f.label} ${o?.label ?? r.op}${o?.needs ? ` ${f.options?.find((x) => x.value === r.value)?.label ?? r.value}` : ""}`;
          }).join(", ")}
          {". "}
          <Link href={path} className={cn(buttonVariants({ variant: "link" }), "inline text-[12.5px]")}>
            Clear
          </Link>
        </p>
      )}
    </div>
  );
}
