"use client";
import { useState } from "react";
import { Input } from "@/components/ui/input";

/** A whole number that can be below zero. What's typed stays as typed until the box is left, so "-" can come first. */
export function PointsBox({ id, label, n, onChange }: { id?: string; label: string; n: number; onChange: (n: number) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <Input
      id={id}
      aria-label={label}
      className="w-20 shrink-0 text-right tabular-nums"
      value={typed ?? String(n)}
      maxLength={5}
      onFocus={(e) => e.target.select()}
      onChange={(e) => {
        const t = e.target.value.replace(/[^\d-]/g, "").replace(/(?!^)-/g, "");
        setTyped(t);
        onChange(Math.max(-1000, Math.min(1000, Number(t) || 0)));
      }}
      onBlur={() => setTyped(null)}
    />
  );
}
