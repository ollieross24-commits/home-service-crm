"use client";
import Link from "next/link";
import { useState } from "react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { ActionForm, SubmitButton } from "@/components/action-form";
import { INDUSTRIES } from "@/lib/industries";
import { cn } from "@/lib/utils";
import { saveTradesAction } from "./actions";

/**
 * Every trade this business runs, under one name and one subscription. Switching a trade on adds its price book and
 * screens; switching it off hides them and deletes nothing. A different brand is a separate business.
 */
export function IndustriesForm({ current, canEdit, canAdd }: { current: string[]; canEdit: boolean; canAdd: boolean }) {
  const [on, setOn] = useState<string[]>(current);
  return (
    <Card>
      <CardHeader title="Services & trades" />
      <CardBody>
        <ActionForm action={saveTradesAction} className="space-y-4">
          <p className="text-[13.5px] text-muted-foreground">Pick everything this business does. Switching a trade off hides its pages; nothing is deleted.</p>
          <div className="grid gap-2.5 sm:grid-cols-2">
            {INDUSTRIES.map((i) => {
              const checked = on.includes(i.key);
              return (
                <label key={i.key} className={cn("flex cursor-pointer gap-3 rounded-lg border p-3 text-[14px] transition-colors has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-primary/40", checked ? "border-primary bg-primary-soft/50" : "border-border hover:border-border-strong", !canEdit && "cursor-default opacity-80")}>
                  <input type="checkbox" name="industries[]" value={i.key} checked={checked} disabled={!canEdit} onChange={() => setOn((c) => (checked ? c.filter((x) => x !== i.key) : [...c, i.key]))} className="mt-0.5 size-4 accent-[var(--primary)]" />
                  <span>
                    <span className="block font-medium">{i.label}</span>
                    <span className="block text-[12.5px] text-muted-foreground">{i.description}</span>
                  </span>
                </label>
              );
            })}
          </div>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-[13px] text-muted-foreground">
              A separate brand with its own customers and books?{" "}
              {canAdd ? (
                <Link href="/businesses/new" className="font-medium text-primary hover:underline">
                  Add a business
                </Link>
              ) : (
                "The owner can add one."
              )}
            </p>
            {canEdit && <SubmitButton disabled={!on.length}>Save trades</SubmitButton>}
          </div>
        </ActionForm>
      </CardBody>
    </Card>
  );
}
