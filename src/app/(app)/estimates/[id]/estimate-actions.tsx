"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Copy, ExternalLink, Mail, MoreHorizontal, Pencil, Send, Trash2, Files } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { HistoryItem } from "@/components/history-item";
import { Input } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/switch";
import { Alert } from "@/components/ui/misc";
import { TextDocButton } from "@/components/crm/text-doc-button";
import { EmailDocButton } from "@/components/crm/email-doc-button";
import { acceptByStaffAction, deleteEstimateAction, duplicateEstimateAction, markSentAction, sendEstimateAction } from "../actions";

export function EstimateActions({
  estimate,
  perms,
  emailConnected = false,
}: {
  estimate: { id: string; status: string; publicUrl: string; recipientEmail: string | null; jobId: string | null; optional: { id: string; name: string; selected: boolean }[] };
  perms: { send: boolean; edit: boolean; create: boolean; del: boolean; accept: boolean; history: boolean };
  /** The business's own email domain is verified, so Squall can send it for them. */
  emailConnected?: boolean;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [sendOpen, setSendOpen] = useState(false);
  const [acceptOpen, setAcceptOpen] = useState(false);
  const [to, setTo] = useState(estimate.recipientEmail ?? "");
  const [sendError, setSendError] = useState<string | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set(estimate.optional.filter((o) => o.selected).map((o) => o.id)));
  const open = ["draft", "sent", "viewed"].includes(estimate.status);
  const run = (fn: () => Promise<{ ok: boolean | null; message?: string } | void>) =>
    start(async () => {
      const r = await fn();
      if (r && r.ok === false) toast.error(r.message ?? "Failed");
      else if (r?.message) toast.success(r.message);
      router.refresh();
    });
  return (
    <div className="flex flex-wrap gap-2">
      {perms.send && open && emailConnected && (
        <Button onClick={() => setSendOpen(true)}>
          <Send /> Send
        </Button>
      )}
      {perms.send && open && <EmailDocButton kind="estimate" id={estimate.id} />}
      <Button
        variant="secondary"
        onClick={() => {
          navigator.clipboard.writeText(estimate.publicUrl);
          toast.success("Customer link copied");
        }}
      >
        <Copy /> Copy link
      </Button>
      {perms.send && open && <TextDocButton kind="estimate" id={estimate.id} />}
      {perms.accept && open && (
        <Button variant="secondary" onClick={() => setAcceptOpen(true)}>
          <Check /> Mark accepted
        </Button>
      )}
      <Dropdown>
        <DropdownTrigger asChild>
          <Button variant="secondary" size="icon" aria-label="More actions">
            <MoreHorizontal />
          </Button>
        </DropdownTrigger>
        <DropdownContent>
          <DropdownItem asChild>
            <a href={estimate.publicUrl} target="_blank" rel="noreferrer">
              <ExternalLink /> View as customer
            </a>
          </DropdownItem>
          {perms.edit && open && (
            <DropdownItem asChild>
              <Link href={`/estimates/${estimate.id}/edit`}>
                <Pencil /> Edit
              </Link>
            </DropdownItem>
          )}
          {perms.send && estimate.status === "draft" && (
            <DropdownItem onSelect={() => run(() => markSentAction(estimate.id))}>
              <Mail /> Mark as sent (shared another way)
            </DropdownItem>
          )}
          {perms.create && (
            <DropdownItem onSelect={() => run(() => duplicateEstimateAction(estimate.id))}>
              <Files /> Duplicate
            </DropdownItem>
          )}
          {perms.history && <HistoryItem record={`estimates:${estimate.id}`} />}
          {perms.del && !["accepted", "converted"].includes(estimate.status) && (
            <>
              <DropdownSeparator />
              <DropdownItem className="text-danger" onSelect={() => confirm("Delete this estimate?") && run(() => deleteEstimateAction(estimate.id))}>
                <Trash2 /> Delete
              </DropdownItem>
            </>
          )}
        </DropdownContent>
      </Dropdown>

      <Dialog open={sendOpen} onOpenChange={setSendOpen}>
        <DialogContent title="Send estimate" description="The customer gets a link to review, choose add-ons, sign and book.">
          <DialogBody>
            {sendError && <Alert tone="warning">{sendError}</Alert>}
            <Field label="Email to">
              <Input type="email" value={to} onChange={(e) => setTo(e.target.value)} />
            </Field>
            <p className="text-[12.5px] text-muted-foreground">Texting estimates arrives with the Quo integration.</p>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setSendOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              onClick={() =>
                start(async () => {
                  const r = await sendEstimateAction(estimate.id, to || undefined);
                  if (r.ok) {
                    toast.success(r.message);
                    setSendOpen(false);
                    setSendError(null);
                  } else setSendError(r.message);
                  router.refresh();
                })
              }
            >
              <Send /> Send email
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={acceptOpen} onOpenChange={setAcceptOpen}>
        <DialogContent title="Mark as accepted" description="Use this when the customer said yes in person or on the phone. A job is created for scheduling.">
          <DialogBody>
            {estimate.optional.length > 0 ? (
              <div className="space-y-2">
                <p className="text-[13.5px] font-medium">Which add-ons did they choose?</p>
                {estimate.optional.map((o) => (
                  <label key={o.id} className="flex items-center gap-2 text-[13.5px]">
                    <Checkbox
                      checked={chosen.has(o.id)}
                      onCheckedChange={(v) =>
                        setChosen((s) => {
                          const n = new Set(s);
                          if (v) n.add(o.id);
                          else n.delete(o.id);
                          return n;
                        })
                      }
                    />
                    {o.name}
                  </label>
                ))}
              </div>
            ) : (
              <p className="text-[13.5px]">A new unscheduled job will be created from this estimate.</p>
            )}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setAcceptOpen(false)}>
              Cancel
            </Button>
            <Button loading={pending} onClick={() => run(() => acceptByStaffAction(estimate.id, [...chosen]))}>
              Accept & create job
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {estimate.jobId && (
        <Link href={`/jobs/${estimate.jobId}`} className={buttonVariants({ variant: "subtle" })}>
          Open job
        </Link>
      )}
    </div>
  );
}
