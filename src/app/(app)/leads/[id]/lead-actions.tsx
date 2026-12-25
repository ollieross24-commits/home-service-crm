"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, FileText, MoreHorizontal, Pencil, PhoneCall, Trash2, UserPlus } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { HistoryItem } from "@/components/history-item";
import { Select } from "@/components/ui/input";
import { LeadForm, type LeadFormOptions, type LeadFormValues } from "../lead-form";
import { contactedAction, convertLeadAction, deleteLeadAction, moveStageAction } from "../actions";

export function LeadActions({ lead, opts, perms }: { lead: { id: string; customerId: string | null; stageId: string; form: LeadFormValues }; opts: LeadFormOptions; perms: { edit: boolean; convert: boolean; estimate: boolean; del: boolean; history: boolean } }) {
  const router = useRouter();
  const [edit, setEdit] = useState(false);
  const [pending, start] = useTransition();
  const run = (fn: () => Promise<{ ok: boolean | null; message?: string } | undefined>) =>
    start(async () => {
      const r = await fn();
      if (r && r.ok === false) toast.error(r.message ?? "Failed");
      else if (r?.message) toast.success(r.message);
      router.refresh();
    });
  return (
    <div className="flex flex-wrap items-center gap-2">
      {perms.edit && (
        <Select aria-label="Stage" value={lead.stageId} disabled={pending} onChange={(e) => run(() => moveStageAction(lead.id, e.target.value))} className="w-36">
          {opts.stages.map((s) => (
            <option key={s.id} value={s.id}>
              {s.name}
            </option>
          ))}
        </Select>
      )}
      {perms.estimate && (
        <Link href={lead.customerId ? `/estimates/new?customer=${lead.customerId}` : `/estimates/new?lead=${lead.id}`} className={buttonVariants({})}>
          <FileText /> Create estimate
        </Link>
      )}
      {perms.convert && !lead.customerId && (
        <Button variant="secondary" loading={pending} onClick={() => run(() => convertLeadAction(lead.id))}>
          <UserPlus /> Convert to customer
        </Button>
      )}
      <Dropdown>
        <DropdownTrigger asChild>
          <Button variant="secondary" size="icon" aria-label="More actions">
            <MoreHorizontal />
          </Button>
        </DropdownTrigger>
        <DropdownContent>
          {perms.edit && (
            <>
              <DropdownItem onSelect={() => setEdit(true)}>
                <Pencil /> Edit lead
              </DropdownItem>
              <DropdownItem onSelect={() => run(() => contactedAction(lead.id))}>
                <PhoneCall /> Mark contacted now
              </DropdownItem>
            </>
          )}
          {lead.customerId && (
            <DropdownItem asChild>
              <Link href={`/customers/${lead.customerId}`}>
                <CheckCircle2 /> Open customer
              </Link>
            </DropdownItem>
          )}
          {perms.history && <HistoryItem record={`leads:${lead.id}`} />}
          {perms.del && (
            <DropdownItem className="text-danger" onSelect={() => confirm("Delete this lead?") && run(() => deleteLeadAction(lead.id))}>
              <Trash2 /> Delete
            </DropdownItem>
          )}
        </DropdownContent>
      </Dropdown>
      <Dialog open={edit} onOpenChange={setEdit}>
        <DialogContent title="Edit lead" size="lg">
          <LeadForm opts={opts} initial={lead.form} onDone={() => setEdit(false)} />
        </DialogContent>
      </Dialog>
    </div>
  );
}
