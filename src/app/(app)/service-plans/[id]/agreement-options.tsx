"use client";
import { useState, useTransition } from "react";
import { toast } from "sonner";
import { Check } from "lucide-react";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { AGREEMENT_OPTIONS } from "@/server/domain/plans/agreement-options";
import { saveAgreementOptionsAction } from "../actions";

/** Buttons that switch agreement clauses on and off. Changing one rewrites the agreement the next time it is sent. */
export function AgreementOptions({
  planId,
  initial,
  editable,
  hasSentAgreement,
}: {
  planId: string;
  initial: Record<string, boolean>;
  editable: boolean;
  hasSentAgreement: boolean;
}) {
  const [on, setOn] = useState(initial);
  const [saved, setSaved] = useState(initial);
  const [pending, start] = useTransition();
  const dirty = AGREEMENT_OPTIONS.some((o) => on[o.key] !== saved[o.key]);
  const save = () =>
    start(async () => {
      const r = await saveAgreementOptionsAction(planId, on);
      if (r && !r.ok) return void toast.error(r.message ?? "Couldn't save");
      setSaved(on);
    });
  const group = (g: "scope" | "terms", title: string) => (
    <div>
      <p className="mb-1.5 text-[12px] font-medium text-muted-foreground">{title}</p>
      <div className="flex flex-wrap gap-2">
        {AGREEMENT_OPTIONS.filter((o) => o.group === g).map((o) => (
          <button
            key={o.key}
            type="button"
            disabled={!editable}
            aria-pressed={on[o.key]}
            title={o.hint}
            onClick={() => setOn((s) => ({ ...s, [o.key]: !s[o.key] }))}
            className="inline-flex items-center gap-1.5 rounded-full border border-border px-3 py-1.5 text-[13px] font-medium text-muted-foreground hover:border-primary/50 disabled:opacity-60 aria-pressed:border-primary aria-pressed:bg-primary-soft aria-pressed:text-foreground"
          >
            <Check className={`size-3.5 ${on[o.key] ? "text-primary" : "opacity-0"}`} aria-hidden />
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
  return (
    <Card>
      <CardHeader
        title="What the agreement says"
        description={editable ? "Tap to switch a part on or off. The agreement is written from these when you send it." : "Set when the agreement was sent."}
      />
      <CardBody className="space-y-4">
        {group("scope", "Included in every visit")}
        {group("terms", "Terms")}
        {editable && dirty && (
          <div className="flex flex-wrap items-center gap-3">
            <Button size="sm" loading={pending} onClick={save}>
              Save
            </Button>
            {hasSentAgreement && (
              <p className="text-[12.5px] text-muted-foreground">
                The agreement already sent will be withdrawn. Send it again after saving.
              </p>
            )}
          </div>
        )}
      </CardBody>
    </Card>
  );
}
