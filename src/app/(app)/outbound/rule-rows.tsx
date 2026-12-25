"use client";
import { X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input, Select } from "@/components/ui/input";
import { BASE_FIELDS, OPS, customKind, type FilterField, type ProspectRule } from "@/lib/outbound-filters";
import { cn } from "@/lib/utils";

type Named = { id: string; name: string };
export type FieldDef = { id: string; key: string; label: string; type: string; options: string[] };

export function filterFields(lists: Named[], owners: Named[], fields: FieldDef[]): FilterField[] {
  const opts = (rows: Named[]) => rows.map((r) => ({ value: r.id, label: r.name }));
  return [
    ...BASE_FIELDS.map((f) => (f.key === "listId" ? { ...f, options: opts(lists) } : f.key === "ownerId" ? { ...f, options: opts(owners) } : f)),
    ...fields.map((f) => ({ key: `custom.${f.key}`, label: f.label, kind: customKind(f.type), options: f.options.map((o) => ({ value: o, label: o })) })),
  ];
}

const fieldOf = (all: FilterField[], key: string) => all.find((f) => f.key === key) ?? all[0];
const opOf = (all: FilterField[], r: ProspectRule) => OPS[fieldOf(all, r.field).kind].find((o) => o.value === r.op);
/** Leaves out rules that still need a value. */
export const readyRules = (all: FilterField[], rules: ProspectRule[]) => rules.filter((r) => !(opOf(all, r)?.needs ?? true) || r.value.trim());

/** A set of rules as one line: "Stage is New, Tag includes roofing". */
export const rulesText = (all: FilterField[], rules: ProspectRule[]) =>
  rules
    .map((r) => {
      const f = fieldOf(all, r.field);
      const o = opOf(all, r);
      return `${f.label} ${o?.label ?? r.op}${o?.needs ? ` ${f.options?.find((x) => x.value === r.value)?.label ?? r.value}` : ""}`;
    })
    .join(", ");

/** One line per rule: what, how, value. Every rule has to fit. */
export function RuleRows({ all, rules, onChange, tags, onEnter, narrow }: { all: FilterField[]; rules: ProspectRule[]; onChange: (r: ProspectRule[]) => void; tags: string[]; onEnter?: () => void; narrow?: boolean }) {
  const set = (i: number, p: Partial<ProspectRule>) => onChange(rules.map((r, j) => (j === i ? { ...r, ...p } : r)));
  return rules.map((r, i) => {
    const f = fieldOf(all, r.field);
    const needs = opOf(all, r)?.needs ?? true;
    return (
      <div key={i} className={cn("grid grid-cols-[1fr_1fr_auto] items-center gap-2", !narrow && "sm:grid-cols-[200px_180px_minmax(0,260px)_auto]")}>
        <Select aria-label="Filter by" value={r.field} onChange={(e) => set(i, { field: e.target.value, op: OPS[fieldOf(all, e.target.value).kind][0].value, value: "" })}>
          {all.map((x) => (
            <option key={x.key} value={x.key}>
              {x.label}
            </option>
          ))}
        </Select>
        <Select aria-label="Condition" value={r.op} onChange={(e) => set(i, { op: e.target.value })}>
          {OPS[f.kind].map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </Select>
        {(needs || !narrow) && (
          <div className={cn("col-span-2 row-start-2", !narrow && "sm:col-span-1 sm:row-start-auto")}>
            {needs &&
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
                <Input aria-label="Value" inputMode={f.kind === "text" ? undefined : "numeric"} value={r.value} onChange={(e) => set(i, { value: e.target.value })} placeholder={f.kind === "days" ? "Days" : ""} onKeyDown={(e) => e.key === "Enter" && onEnter?.()} />
              ))}
          </div>
        )}
        <Button type="button" variant="ghost" size="icon-sm" className="col-start-3 row-start-1 sm:col-start-auto sm:row-start-auto" aria-label={`Remove the ${f.label} rule`} onClick={() => onChange(rules.filter((_, j) => j !== i))}>
          <X />
        </Button>
      </div>
    );
  });
}
