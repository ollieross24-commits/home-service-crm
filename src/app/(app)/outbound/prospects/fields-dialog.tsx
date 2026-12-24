"use client";
import { useState } from "react";
import { Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { archiveFieldAction, saveFieldAction } from "../crm-actions";
import { useRun } from "@/lib/use-run";
import type { FieldDef } from "./filter-bar";

const TYPES = { text: "Text", number: "Number", date: "Date", select: "Pick from choices", checkbox: "Yes or no" } as const;

/** The business's own fields on a prospect. */
export function FieldsDialog({ open, onOpenChange, fields }: { open: boolean; onOpenChange: (o: boolean) => void; fields: FieldDef[] }) {
  const { pending, run } = useRun();
  const [label, setLabel] = useState("");
  const [type, setType] = useState<keyof typeof TYPES>("text");
  const [options, setOptions] = useState("");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent title="Your own fields" description="Track anything you like about a prospect. You can filter and export by these.">
        <DialogBody>
          {fields.length > 0 && (
            <ul className="divide-y divide-border rounded-lg border border-border">
              {fields.map((f) => (
                <li key={f.id} className="flex items-center gap-3 px-3 py-2 text-[13.5px]">
                  <span className="min-w-0 flex-1 truncate font-medium">{f.label}</span>
                  <span className="truncate text-[12.5px] text-muted-foreground">{f.type === "select" ? f.options.join(", ") : TYPES[f.type as keyof typeof TYPES]}</span>
                  <Button variant="danger-ghost" size="icon-sm" aria-label={`Remove ${f.label}`} disabled={pending} onClick={() => run(() => archiveFieldAction(f.id))}>
                    <Trash2 />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              run(() => saveFieldAction({ label, type, options: options.split(",").map((o) => o.trim()).filter(Boolean) }), () => { setLabel(""); setOptions(""); });
            }}
          >
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="New field" htmlFor="nf-label">
                <Input id="nf-label" value={label} onChange={(e) => setLabel(e.target.value)} placeholder="Trucks on the road" maxLength={60} />
              </Field>
              <Field label="Kind" htmlFor="nf-type">
                <Select id="nf-type" value={type} onChange={(e) => setType(e.target.value as keyof typeof TYPES)}>
                  {Object.entries(TYPES).map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </Select>
              </Field>
            </div>
            {type === "select" && (
              <Field label="Choices" htmlFor="nf-options" hint="Separate them with commas">
                <Input id="nf-options" value={options} onChange={(e) => setOptions(e.target.value)} placeholder="1 to 5, 6 to 20, Over 20" />
              </Field>
            )}
            <Button type="submit" loading={pending} disabled={!label.trim()}>
              Add field
            </Button>
          </form>
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}
