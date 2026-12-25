"use client";
import Link from "next/link";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Archive, ArchiveRestore, Combine, FileText, MapPin, MoreHorizontal, Pencil, Plus, Star, Trash2, Briefcase } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownSeparator, DropdownTrigger } from "@/components/ui/dropdown";
import { HistoryItem } from "@/components/history-item";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Checkbox } from "@/components/ui/switch";
import { Badge } from "@/components/ui/badge";
import { CustomerPicker, type CustomerOption } from "@/components/crm/customer-picker";
import { AddressField } from "@/components/crm/address-field";
import { CustomerForm, type CustomFieldDef, type CustomerFormValues } from "../customer-form";
import { archiveCustomerAction, deleteCustomerAction, mergeCustomerAction, removeAddressAction, saveAddressAction } from "../actions";
import { showInDueAction } from "../due/actions";

/** Puts a snoozed (or "not coming back") customer back on Due for service. */
export function ShowInDueButton({ customerId }: { customerId: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <button
      type="button"
      disabled={pending}
      className="-my-1 py-1 font-medium text-primary hover:underline disabled:opacity-50"
      onClick={() =>
        start(async () => {
          const r = await showInDueAction(customerId);
          if (r.ok) toast.success(r.message ?? "Done");
          else toast.error(r.message ?? "That didn't work. Try again.");
          router.refresh();
        })
      }
    >
      Show in Due for service
    </button>
  );
}

export function CustomerActions({
  customer,
  sources,
  customFields,
  perms,
}: {
  customer: { id: string; displayName: string; archived: boolean; form: CustomerFormValues };
  sources: { id: string; name: string }[];
  customFields: CustomFieldDef[];
  perms: { edit: boolean; archive: boolean; merge: boolean; estimate: boolean; job: boolean; history: boolean };
}) {
  const router = useRouter();
  const [editOpen, setEditOpen] = useState(false);
  const [mergeOpen, setMergeOpen] = useState(false);
  const [dupe, setDupe] = useState<CustomerOption | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="flex flex-wrap gap-2">
      {perms.job && (
        <Link href={`/jobs/new?customer=${customer.id}`} className={buttonVariants({})}>
          <Briefcase /> New job
        </Link>
      )}
      {perms.estimate && (
        <Link href={`/estimates/new?customer=${customer.id}`} className={buttonVariants({ variant: "secondary" })}>
          <FileText /> New estimate
        </Link>
      )}
      {perms.edit && (
        // On a phone the pencil alone keeps all four actions on one line.
        <Button variant="secondary" onClick={() => setEditOpen(true)} aria-label="Edit" className="max-sm:w-9 max-sm:px-0">
          <Pencil /> <span className="max-sm:hidden">Edit</span>
        </Button>
      )}
      {(perms.archive || perms.merge || perms.history) && (
        <Dropdown>
          <DropdownTrigger asChild>
            <Button variant="secondary" size="icon" aria-label="More actions">
              <MoreHorizontal />
            </Button>
          </DropdownTrigger>
          <DropdownContent>
            {perms.merge && (
              <DropdownItem onSelect={() => setMergeOpen(true)}>
                <Combine /> Merge a duplicate into this customer
              </DropdownItem>
            )}
            {perms.history && <HistoryItem record={`customers:${customer.id}`} />}
            {perms.archive && (
              <>
                <DropdownSeparator />
                <DropdownItem
                  onSelect={() =>
                    start(async () => {
                      const r = await archiveCustomerAction(customer.id, !customer.archived);
                      r.ok ? toast.success(r.message) : toast.error(r.message);
                      router.refresh();
                    })
                  }
                >
                  {customer.archived ? <ArchiveRestore /> : <Archive />} {customer.archived ? "Restore" : "Archive"}
                </DropdownItem>
                <DropdownItem
                  onSelect={() => {
                    if (!confirm(`Delete ${customer.displayName}? They disappear from your lists. Past jobs and invoices stay on file for your records.`)) return;
                    start(async () => {
                      const r = await deleteCustomerAction(customer.id);
                      if (r && !r.ok) toast.error(r.message ?? "Couldn't delete this customer.");
                    });
                  }}
                >
                  <Trash2 /> Delete customer
                </DropdownItem>
              </>
            )}
          </DropdownContent>
        </Dropdown>
      )}

      <Dialog open={editOpen} onOpenChange={setEditOpen}>
        <DialogContent title={`Edit ${customer.displayName}`} size="lg">
          <CustomerForm initial={customer.form} sources={sources} customFields={customFields} onDone={() => setEditOpen(false)} />
        </DialogContent>
      </Dialog>

      <Dialog open={mergeOpen} onOpenChange={setMergeOpen}>
        <DialogContent title="Merge duplicate customer" description={`Everything from the duplicate moves to ${customer.displayName}, then the duplicate is removed.`}>
          <DialogBody>
            <CustomerPicker value={dupe} onChange={setDupe} />
            {dupe?.id === customer.id && <p className="text-[12.5px] text-danger">Choose a different customer.</p>}
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setMergeOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="danger"
              disabled={!dupe || dupe.id === customer.id}
              loading={pending}
              onClick={() =>
                dupe &&
                confirm(`Merge ${dupe.name} into ${customer.displayName}? This can't be undone.`) &&
                start(async () => {
                  const r = await mergeCustomerAction(dupe.id, customer.id);
                  if (r && !r.ok) toast.error(r.message);
                })
              }
            >
              Merge
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

type Addr = { id: string; label: string | null; line1: string; line2: string | null; city: string | null; province: string | null; postalCode: string | null; accessNotes: string | null; isPrimary: boolean; lat?: number | null; lng?: number | null };

export function AddressList({ customerId, addresses, canEdit }: { customerId: string; addresses: Addr[]; canEdit: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Addr | "new" | null>(null);
  const [, start] = useTransition();
  const a = editing === "new" ? null : editing;
  return (
    <div className="space-y-2">
      {addresses.length === 0 && <p className="text-[13.5px] text-muted-foreground">No addresses yet.</p>}
      {addresses.map((ad) => {
        const q = encodeURIComponent([ad.line1, ad.city, ad.province, ad.postalCode].filter(Boolean).join(", "));
        return (
          <div key={ad.id} className="rounded-md border border-border p-3">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 text-[13.5px]">
                <p className="font-medium">
                  {ad.label && <span className="mr-1.5 text-muted-foreground">{ad.label}:</span>}
                  {ad.line1}
                  {ad.line2 && `, ${ad.line2}`}
                </p>
                <p className="text-muted-foreground">{[ad.city, ad.province, ad.postalCode].filter(Boolean).join(", ")}</p>
                {ad.accessNotes && <p className="mt-1 text-[12.5px] text-warning">{ad.accessNotes}</p>}
              </div>
              {ad.isPrimary && (
                <Badge tone="primary">
                  <Star className="size-3" /> Primary
                </Badge>
              )}
            </div>
            <div className="mt-2 flex gap-1">
              <a className={buttonVariants({ variant: "ghost", size: "sm" })} href={`https://www.google.com/maps/dir/?api=1&destination=${q}`} target="_blank" rel="noreferrer">
                <MapPin /> Directions
              </a>
              {canEdit && (
                <>
                  <Button variant="ghost" size="sm" onClick={() => setEditing(ad)}>
                    <Pencil /> Edit
                  </Button>
                  <Button
                    variant="danger-ghost"
                    size="sm"
                    onClick={() =>
                      confirm("Remove this address?") &&
                      start(async () => {
                        const r = await removeAddressAction(ad.id, customerId);
                        r.ok ? toast.success(r.message) : toast.error(r.message);
                        router.refresh();
                      })
                    }
                  >
                    <Trash2 />
                  </Button>
                </>
              )}
            </div>
          </div>
        );
      })}
      {canEdit && (
        <Button variant="secondary" size="sm" onClick={() => setEditing("new")}>
          <Plus /> Add address
        </Button>
      )}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && (
          <DialogContent title={a ? "Edit address" : "Add address"}>
            <ActionForm action={saveAddressAction} onSuccess={() => setEditing(null)}>
              <DialogBody>
                <FormError />
                {a && <input type="hidden" name="id" value={a.id} />}
                <input type="hidden" name="customerId" value={customerId} />
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField name="label" label="Label" placeholder="Home, Cottage, Rental…" defaultValue={a?.label ?? ""} />
                  <div className="sm:col-span-2">
                    <AddressField
                      names={{}}
                      required
                      defaultValue={{ line1: a?.line1 ?? "", line2: a?.line2 ?? "", city: a?.city ?? "", province: a?.province ?? "PE", postalCode: a?.postalCode ?? "", lat: a?.lat ?? null, lng: a?.lng ?? null }}
                    />
                  </div>
                  <TextField name="accessNotes" label="Access notes" defaultValue={a?.accessNotes ?? ""} className="sm:col-span-2" />
                </div>
                <label className="flex items-center gap-2 text-[13.5px]">
                  <Checkbox name="isPrimary" defaultChecked={a?.isPrimary ?? addresses.length === 0} /> Primary address
                </label>
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <SubmitButton>Save address</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
