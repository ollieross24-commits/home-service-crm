"use client";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { setChargeTaxAction } from "../actions";

export function TaxToggle({ on, canEdit }: { on: boolean; canEdit: boolean }) {
  const [value, setValue] = useState(on);
  const [pending, start] = useTransition();
  return (
    <Card>
      <CardHeader title="Tax" description="Tax filing and rules are up to you. The app only adds a 15% tax line when you want it." />
      <CardBody className="space-y-2 text-[14px]">
        <label className="flex items-center gap-3">
          <Switch
            checked={value}
            disabled={!canEdit || pending}
            aria-label="Add 15% tax to new estimates and invoices"
            onCheckedChange={(v) =>
              start(async () => {
                setValue(v);
                const r = await setChargeTaxAction(v);
                r.ok ? toast.success(v ? "15% tax will be added by default" : "No tax by default") : (toast.error(r.message), setValue(!v));
              })
            }
          />
          Add 15% tax to new estimates, invoices, jobs and plans
        </label>
        <p className="text-[13px] text-muted-foreground">You can still switch tax on or off on any single estimate or invoice.</p>
      </CardBody>
    </Card>
  );
}
