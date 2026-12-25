"use client";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { useRun } from "@/lib/use-run";
import { deleteSavedAction, saveSavedAction } from "../message-actions";

export type SavedDetail = { id: string; name: string; key: string; value: string };

/** Words written once and used in many places. */
export function SavedCard({ saved, canEdit }: { saved: SavedDetail[]; canEdit: boolean }) {
  const { pending, run } = useRun();
  const [edit, setEdit] = useState<{ id?: string; name: string; value: string } | null>(null);
  return (
    <Card>
      <CardHeader
        title="Saved details"
        description="Write something once, like this month's offer, and use it in messages, workflows, pages, scripts and proposals. Change it here and it changes everywhere that hasn't gone out yet."
        actions={
          canEdit ? (
            <Button size="sm" variant="secondary" onClick={() => setEdit({ name: "", value: "" })}>
              <Plus /> New detail
            </Button>
          ) : undefined
        }
      />
      {saved.length === 0 ? (
        <CardBody className="text-[13.5px] text-muted-foreground">Nothing saved yet. Try your offer, your starting price or how fast you answer.</CardBody>
      ) : (
        <ul className="divide-y divide-border">
          {saved.map((d) => (
            <li key={d.id} className="flex items-start gap-4 px-5 py-3 text-[13.5px]">
              <span className="min-w-0 flex-1">
                <span className="block font-medium">{d.name}</span>
                <span className="line-clamp-2 whitespace-pre-wrap break-words text-[13px] text-muted-foreground">{d.value}</span>
              </span>
              {canEdit && (
                <Button size="sm" variant="ghost" aria-label={`Edit ${d.name}`} onClick={() => setEdit({ id: d.id, name: d.name, value: d.value })}>
                  Edit
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      <Dialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)}>
        {edit && (
          <DialogContent size="sm" title={edit.id ? "Edit saved detail" : "New saved detail"}>
            <DialogBody>
              <Field label="Name" htmlFor="sd-name" required hint="Only your team sees this.">
                <Input id="sd-name" value={edit.name} onChange={(e) => setEdit({ ...edit, name: e.target.value })} placeholder="This month's offer" maxLength={60} />
              </Field>
              <Field label="What it says" htmlFor="sd-value" required>
                <Textarea id="sd-value" rows={3} value={edit.value} onChange={(e) => setEdit({ ...edit, value: e.target.value })} placeholder="No setup fee until March 31" maxLength={1000} />
              </Field>
            </DialogBody>
            <DialogFooter>
              {edit.id && (
                <Button variant="danger-ghost" className="mr-auto" disabled={pending} onClick={() => confirm(`Delete "${edit.name}"?`) && run(() => deleteSavedAction(edit.id!), () => setEdit(null))}>
                  Delete
                </Button>
              )}
              <Button variant="secondary" onClick={() => setEdit(null)}>
                Cancel
              </Button>
              <Button loading={pending} disabled={!edit.name.trim() || !edit.value.trim()} onClick={() => run(() => saveSavedAction(edit), () => setEdit(null))}>
                Save detail
              </Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </Card>
  );
}
