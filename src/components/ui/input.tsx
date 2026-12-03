"use client";
import type { ComponentProps } from "react";
import { cn } from "@/lib/utils";

export const inputClass =
  "flex h-9 w-full rounded-md border border-border-strong bg-surface px-3 text-[14px] shadow-sm transition-colors placeholder:text-subtle-foreground focus-visible:outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/25 disabled:cursor-not-allowed disabled:opacity-60 aria-[invalid=true]:border-danger";

// Former number boxes keep only what Number() understands: "$1,250" becomes "1250".
const NUMBER_CHARS = /[^0-9.\-]/g;

/**
 * Number boxes are plain text boxes with a number keypad: the browser's own number field rejects values that don't
 * match its step ("enter a valid value") and fights the cursor. Tapping a number selects it, so typing replaces a
 * filler like 0.00 instead of adding to it. The server still checks every value.
 */
export function Input({ className, type, inputMode, onFocus, onChange, step, min, max, ...props }: ComponentProps<"input">) {
  const wasNumber = type === "number";
  const numeric = wasNumber || inputMode === "decimal" || inputMode === "numeric";
  return (
    <input
      className={cn(inputClass, className)}
      type={wasNumber ? "text" : type}
      inputMode={wasNumber ? "decimal" : inputMode}
      autoComplete={numeric ? (props.autoComplete ?? "off") : props.autoComplete}
      // min/max/step only mean something to the browser's number field; keep them for real ranges like dates.
      {...(wasNumber ? {} : { step, min, max })}
      onFocus={(e) => {
        onFocus?.(e);
        if (!numeric) return;
        const el = e.currentTarget;
        // After the tap has placed the cursor, select the whole value (Safari undoes a select made during focus).
        requestAnimationFrame(() => {
          if (document.activeElement === el) el.select();
        });
      }}
      onChange={(e) => {
        if (wasNumber) {
          const clean = e.currentTarget.value.replace(NUMBER_CHARS, "");
          if (clean !== e.currentTarget.value) e.currentTarget.value = clean;
        }
        onChange?.(e);
      }}
      {...props}
    />
  );
}

export function Textarea({ className, ...props }: ComponentProps<"textarea">) {
  return <textarea className={cn(inputClass, "h-auto min-h-20 py-2", className)} {...props} />;
}

export function Select({ className, children, ...props }: ComponentProps<"select">) {
  return (
    <select className={cn(inputClass, "appearance-none bg-[length:16px] bg-[right_0.6rem_center] bg-no-repeat pr-8", className)} style={{ backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 24 24' fill='none' stroke='%23888' stroke-width='2'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")" }} {...props}>
      {children}
    </select>
  );
}

export function Label({ className, ...props }: ComponentProps<"label">) {
  return <label className={cn("text-[13px] font-medium text-foreground", className)} {...props} />;
}
