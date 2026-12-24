"use client";
import { Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRun } from "@/lib/use-run";
import { cn } from "@/lib/utils";
import type { EmailPreview } from "@/server/domain/outbound";
import { testEmailAction, type EmailDraft } from "./message-actions";

/** An email the way it arrives. Nothing in it can run, and its links go nowhere. */
export function EmailFrame({ html, className }: { html: string; className?: string }) {
  return <iframe title="The email" sandbox="" srcDoc={html} className={cn("block w-full rounded-lg border border-border bg-white", className)} />;
}

/** What the message becomes for a made-up prospect, in place of the box it's written in. */
export function SeenEmail({ id, seen, draft, onBack }: { id: string; seen: EmailPreview; draft: EmailDraft; onBack: () => void }) {
  const { pending, run } = useRun();
  return (
    <div className="space-y-3" role="group" aria-label="Preview">
      <p className="text-[13.5px]">
        <span className="text-muted-foreground">Subject:</span> <span className="font-medium">{seen.subject || "None yet"}</span>
      </p>
      <EmailFrame html={seen.html} className="h-[min(22rem,50dvh)]" />
      {seen.missing.length > 0 && <p className="text-[13px] text-danger">Nothing fills in {seen.missing.map((m) => `{{${m}}}`).join(", ")}, so this can&apos;t go out yet.</p>}
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" size="sm" variant="secondary" onClick={onBack}>
          <Pencil /> Keep writing
        </Button>
        <Button type="button" size="sm" variant="ghost" id={`${id}-test`} loading={pending} disabled={!seen.subject || seen.missing.length > 0} onClick={() => run(() => testEmailAction(draft))}>
          Send me a test
        </Button>
      </div>
      <p className="text-[12.5px] text-muted-foreground">Shown for a made-up prospect, Dana at Northside Heating.</p>
    </div>
  );
}
