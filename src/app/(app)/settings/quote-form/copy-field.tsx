"use client";
import { useId } from "react";
import { Copy, ExternalLink } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";

export function CopyField({ label, value, multiline, openable }: { label: string; value: string; multiline?: boolean; openable?: boolean }) {
  const id = useId();
  return (
    <Field label={label} htmlFor={id}>
      <div className="flex items-start gap-2">
        {multiline ? <Textarea id={id} readOnly value={value} rows={3} className="font-mono text-caption" /> : <Input id={id} readOnly value={value} />}
        <Button
          type="button"
          variant="secondary"
          aria-label={`Copy ${label.toLowerCase()}`}
          onClick={() => navigator.clipboard.writeText(value).then(() => toast.success("Copied"))}
        >
          <Copy />
        </Button>
        {openable && (
          <a href={value} target="_blank" rel="noreferrer" className="inline-flex h-9 items-center rounded-md border border-border px-2.5 hover:bg-surface-2" aria-label="Open form">
            <ExternalLink className="size-4" />
          </a>
        )}
      </div>
    </Field>
  );
}
