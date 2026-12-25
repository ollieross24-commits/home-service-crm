"use client";
import { useRef, useState, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { betterEmail } from "@/lib/email-typo";

/** An email box that offers a fix for a slip like gmial.com. It only offers: what they typed stays until they tap it. */
export function EmailInput({ onBlur, onChange, ...props }: Omit<ComponentProps<typeof Input>, "type">) {
  const box = useRef<HTMLInputElement>(null);
  const [meant, setMeant] = useState<string | null>(null);
  const use = () => {
    const el = box.current;
    if (!el || !meant) return;
    // Typed for them, so forms that keep the value themselves hear about it too.
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(el, meant);
    el.dispatchEvent(new Event("input", { bubbles: true }));
    setMeant(null);
    el.focus();
  };
  return (
    <div className="w-full">
      <Input
        {...props}
        ref={box}
        type="email"
        onBlur={(e) => {
          onBlur?.(e);
          setMeant(betterEmail(e.currentTarget.value));
        }}
        onChange={(e) => {
          onChange?.(e);
          if (meant) setMeant(null);
        }}
      />
      <div aria-live="polite">
        {meant && (
          <button type="button" onClick={use} className="mt-1 py-1 text-left text-[13px] text-foreground">
            Did you mean <span className="break-words font-medium text-primary underline underline-offset-4">{meant}</span>?
          </button>
        )}
      </div>
    </div>
  );
}
