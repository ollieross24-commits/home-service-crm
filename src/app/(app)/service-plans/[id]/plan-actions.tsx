"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  Ban,
  Copy,
  FileSignature,
  MoreHorizontal,
  Plus,
  Repeat,
  Pencil,
  Send,
  SkipForward,
} from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Dropdown,
  DropdownContent,
  DropdownItem,
  DropdownSeparator,
  DropdownTrigger,
} from "@/components/ui/dropdown";
import { Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Alert } from "@/components/ui/misc";
import { TextDocButton } from "@/components/crm/text-doc-button";
import { EmailDocButton } from "@/components/crm/email-doc-button";
import {
  cancelPlanAction,
  offlineAction,
  startWithoutAgreementAction,
  prepareLinkAction,
  sendPlanAction,
  skipVisitAction,
} from "../actions";

export function PlanActions({
  plan,
  perms,
}: {
  plan: {
    id: string;
    status: string;
    publicUrl: string | null;
    customerId: string;
  };
  perms: { edit: boolean; cancel: boolean; create: boolean; noAgreement?: boolean };
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");
  const [msg, setMsg] = useState<{ text: string; url: string | null } | null>(
    null,
  );
  const unsigned =
    plan.status === "draft" || plan.status === "pending_signature";
  return (
    <div className="flex flex-wrap gap-2">
      {perms.edit && unsigned && (
        <Button
          loading={pending}
          onClick={() =>
            start(async () => {
              const r = await sendPlanAction(plan.id);
              if (r.ok) {
                toast.success(r.message);
                setMsg(null);
              } else setMsg({ text: r.message, url: r.url });
              router.refresh();
            })
          }
        >
          <Send /> Send to sign
        </Button>
      )}
      {perms.edit && unsigned && (
        <Button
          variant="secondary"
          onClick={() =>
            start(async () => {
              const r = await prepareLinkAction(plan.id);
              if (r.ok) {
                await navigator.clipboard.writeText(r.url);
                toast.success("Signing link copied");
              } else toast.error(r.message);
              router.refresh();
            })
          }
        >
          <Copy /> Copy signing link
        </Button>
      )}
      {perms.edit && unsigned && (
        <Button
          variant="secondary"
          loading={pending}
          onClick={() =>
            start(async () => {
              const r = await prepareLinkAction(plan.id);
              if (r.ok) router.push(`/service-plans/${plan.id}/sign`);
              else toast.error(r.message);
            })
          }
        >
          <FileSignature /> Sign in person
        </Button>
      )}
      {perms.edit && unsigned && (
        <TextDocButton kind="plan" id={plan.id} label="Text to sign" />
      )}
      {perms.edit && unsigned && <EmailDocButton kind="plan" id={plan.id} label="Email to sign" />}
      {perms.create && !unsigned && (
        <Link
          href={`/service-plans/new?customer=${plan.customerId}`}
          className={buttonVariants({ variant: "secondary" })}
        >
          <Plus /> New plan for this customer
        </Link>
      )}
      <Dropdown>
        <DropdownTrigger asChild>
          <Button variant="secondary" size="icon" aria-label="More actions">
            <MoreHorizontal />
          </Button>
        </DropdownTrigger>
        <DropdownContent>
          {perms.edit && unsigned && (
            <>
              <DropdownItem asChild>
                <Link href={`/service-plans/${plan.id}/edit`}>
                  <Pencil /> Edit plan
                </Link>
              </DropdownItem>
              <DropdownItem
                onSelect={() =>
                  confirm("Mark as signed on paper and start the plan now?") &&
                  start(async () => {
                    const r = await offlineAction(plan.id);
                    r.ok ? toast.success(r.message) : toast.error(r.message);
                    router.refresh();
                  })
                }
              >
                <FileSignature /> Customer signed on paper
              </DropdownItem>
              {perms.noAgreement && (
                <DropdownItem
                  onSelect={() =>
                    confirm("Start this plan with no agreement on file? The customer isn't sent anything.") &&
                    start(async () => {
                      const r = await startWithoutAgreementAction(plan.id);
                      r.ok ? toast.success(r.message) : toast.error(r.message);
                      router.refresh();
                    })
                  }
                >
                  <Repeat /> Start without an agreement
                </DropdownItem>
              )}
            </>
          )}
          {plan.publicUrl && (
            <DropdownItem asChild>
              <a href={plan.publicUrl} target="_blank" rel="noreferrer">
                <FileSignature /> View as customer
              </a>
            </DropdownItem>
          )}
          {perms.cancel &&
            ["active", "draft", "pending_signature"].includes(plan.status) && (
              <>
                <DropdownSeparator />
                <DropdownItem
                  className="text-danger"
                  onSelect={() => setCancelOpen(true)}
                >
                  <Ban /> Cancel plan
                </DropdownItem>
              </>
            )}
        </DropdownContent>
      </Dropdown>
      {msg && (
        <Alert tone="warning" className="w-full">
          {msg.text}{" "}
          {msg.url && (
            <button
              className="text-primary hover:underline"
              onClick={() =>
                navigator.clipboard
                  .writeText(msg.url!)
                  .then(() => toast.success("Link copied"))
              }
            >
              Copy link
            </button>
          )}
        </Alert>
      )}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent
          title="Cancel plan"
          description="Future visits stop and their unstarted jobs are cancelled. Completed visits and invoices stay."
        >
          <DialogBody>
            <Field label="Reason" required>
              <Textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCancelOpen(false)}>
              Keep plan
            </Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() =>
                start(async () => {
                  const r = await cancelPlanAction(plan.id, reason);
                  if (r.ok) {
                    toast.success(r.message);
                    setCancelOpen(false);
                  } else toast.error(r.message);
                  router.refresh();
                })
              }
            >
              Cancel plan
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function SkipVisitButton({
  planId,
  visitId,
}: {
  planId: string;
  visitId: string;
}) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    // The visits table only has room for the icon on a phone. While it works, the spinner takes the icon's place.
    <Button
      variant="ghost"
      size="sm"
      loading={pending}
      aria-label="Skip visit"
      className="max-sm:w-8 max-sm:px-0"
      onClick={() =>
        confirm("Skip this visit? No job will be created for it.") &&
        start(async () => {
          const r = await skipVisitAction(planId, visitId);
          r.ok ? toast.success(r.message) : toast.error(r.message);
          router.refresh();
        })
      }
    >
      {!pending && <SkipForward />} <span className="max-sm:hidden">Skip</span>
    </Button>
  );
}
