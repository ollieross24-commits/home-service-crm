"use client";
import { useId } from "react";
import { GIFT_COLORS } from "@/lib/gift-certificates";
import { cn } from "@/lib/utils";

/** Pick any colour: a colour wheel, a hex box and a few ready-made ones. `auto` lets the colour follow the main one. */
export function ColorField({ label, value, onChange, auto, autoHint }: { label: string; value: string; onChange: (hex: string) => void; auto?: string; autoHint?: string }) {
  const id = useId();
  const shown = value || auto || "#1f4373";
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-[13px] font-medium">
        {label}
      </label>
      <div className="flex flex-wrap items-center gap-2">
        <input id={id} type="color" value={shown} onChange={(e) => onChange(e.target.value.toLowerCase())} className="h-9 w-12 cursor-pointer rounded-md border border-border bg-surface p-0.5" aria-label={`${label}, colour picker`} />
        <input
          value={value}
          placeholder={auto ? "Automatic" : "#1f4373"}
          onChange={(e) => {
            const v = e.target.value.trim();
            if (v === "" || /^#?[0-9a-fA-F]{0,6}$/.test(v)) onChange(v === "" ? "" : `#${v.replace("#", "")}`.toLowerCase());
          }}
          aria-label={`${label}, hex code`}
          className="h-9 w-28 rounded-md border border-border bg-surface px-2 font-mono text-[13px]"
        />
        {GIFT_COLORS.map((c) => (
          <button key={c.hex} type="button" aria-label={c.name} onClick={() => onChange(c.hex)} className={cn("size-7 rounded-full border-2", value === c.hex ? "border-foreground" : "border-transparent")} style={{ background: c.hex }} />
        ))}
        {auto !== undefined && value && (
          <button type="button" onClick={() => onChange("")} className="text-[12.5px] text-primary hover:underline">
            Use automatic
          </button>
        )}
      </div>
      {auto !== undefined && !value && autoHint && <p className="text-[12.5px] text-muted-foreground">{autoHint}</p>}
    </div>
  );
}
