"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EMAIL_LOOKS, type EmailLook } from "@/lib/outbound-email";
import { useRun } from "@/lib/use-run";
import { cn } from "@/lib/utils";
import type { EmailPreview } from "@/server/domain/outbound";
import { previewEmailAction, setEmailLookAction } from "../message-actions";
import { EmailFrame } from "../seen-email";

const SAMPLE = { subject: "A quick idea", body: "Hi {{first_name}},\n\nI had a look at the {{company}} website and found three quick things worth fixing.\n\n[See what I found](https://example.com)\n\nHappy to walk you through it in 15 minutes.\n\n{{my_name}}" };

/** The look of every email that goes out by itself, with a sample of each. */
export function LookDialog({ look, hasLogo, onClose }: { look: EmailLook; hasLogo: boolean; onClose: () => void }) {
  const { pending, run } = useRun();
  const [pick, setPick] = useState(look);
  const [html, setHtml] = useState<Partial<Record<EmailLook, string>>>({});
  useEffect(() => {
    let live = true;
    for (const k of Object.keys(EMAIL_LOOKS) as EmailLook[]) void previewEmailAction({ ...SAMPLE, auto: true, look: k }).then((r) => live && r.ok && setHtml((h) => ({ ...h, [k]: (r.data as EmailPreview).html })));
    return () => {
      live = false;
    };
  }, []);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="How emails look" description="For emails to many, workflows and meeting confirmations. An email you write to one person always looks personal.">
        <DialogBody>
          <fieldset className="grid gap-2 sm:grid-cols-2">
            <legend className="sr-only">How emails look</legend>
            {(Object.keys(EMAIL_LOOKS) as EmailLook[]).map((k) => (
              <label key={k} className={cn("flex cursor-pointer gap-2.5 rounded-lg border border-border p-3 has-focus-visible:ring-2 has-focus-visible:ring-ring", pick === k && "border-primary bg-primary-soft")}>
                <input type="radio" name="look" value={k} checked={pick === k} onChange={() => setPick(k)} className="mt-0.5 accent-[var(--primary)]" />
                <span>
                  <span className="block text-[13.5px] font-medium">{EMAIL_LOOKS[k].name}</span>
                  <span className="block text-[12.5px] text-muted-foreground">{EMAIL_LOOKS[k].note}</span>
                </span>
              </label>
            ))}
          </fieldset>
          {html[pick] ? <EmailFrame html={html[pick]} className="h-[min(25rem,48dvh)]" /> : <div className="h-[min(25rem,48dvh)] rounded-lg border border-border bg-surface-2" aria-busy="true" aria-label="Loading the sample" />}
          {pick === "logo" && !hasLogo && (
            <p className="text-[13px] text-muted-foreground">
              You haven&apos;t added a logo, so your business name shows instead. Add one, and your brand color, in{" "}
              <Link href="/settings" className="font-medium text-foreground underline underline-offset-2">
                Settings
              </Link>
              .
            </p>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="ghost" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} disabled={pick === look} onClick={() => run(() => setEmailLookAction(pick), onClose)}>
            Use this look
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
