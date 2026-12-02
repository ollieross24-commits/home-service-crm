"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2, Users } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Card } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/switch";
import { Avatar, EmptyState } from "@/components/ui/misc";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogFooter,
} from "@/components/ui/dialog";
import { archiveCrewAction, saveCrewAction } from "../settings/catalog-actions";

type Crew = {
  id: string;
  name: string;
  color: string;
  members: { userId: string; name: string; isLead: boolean }[];
};

export function CrewsPanel({
  crews,
  members,
  canManage,
}: {
  crews: Crew[];
  members: { userId: string; name: string }[];
  canManage: boolean;
}) {
  const router = useRouter();
  const [editing, setEditing] = useState<Crew | "new" | null>(null);
  const [, start] = useTransition();
  const c = editing === "new" ? null : editing;
  return (
    <div className="space-y-3">
      {canManage && (
        <div className="flex justify-end">
          <Button variant="secondary" onClick={() => setEditing("new")}>
            <Plus /> New crew
          </Button>
        </div>
      )}
      {crews.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Users />}
            title="No crews yet"
            description="Group people who work together so you can schedule them as a team. Optional — you can also assign people one by one."
          />
        </Card>
      ) : (
        <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {crews.map((cr) => (
            <Card key={cr.id} className="p-4">
              <div className="flex items-center justify-between">
                <p className="flex items-center gap-2 font-semibold">
                  <span
                    className="size-3 rounded-full"
                    style={{ background: cr.color }}
                  />{" "}
                  {cr.name}
                </p>
                {canManage && (
                  <div className="flex">
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Edit ${cr.name}`}
                      onClick={() => setEditing(cr)}
                    >
                      <Pencil />
                    </Button>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      aria-label={`Remove ${cr.name}`}
                      onClick={() =>
                        confirm(`Remove ${cr.name}?`) &&
                        start(async () => {
                          const r = await archiveCrewAction(cr.id);
                          r.ok
                            ? toast.success(r.message)
                            : toast.error(r.message);
                          router.refresh();
                        })
                      }
                    >
                      <Trash2 />
                    </Button>
                  </div>
                )}
              </div>
              <ul className="mt-3 space-y-1.5">
                {cr.members.map((m) => (
                  <li
                    key={m.userId}
                    className="flex items-center gap-2 text-[13.5px]"
                  >
                    <Avatar name={m.name} size={24} /> {m.name}{" "}
                    {m.isLead && (
                      <span className="text-[12px] text-primary">Lead</span>
                    )}
                  </li>
                ))}
                {cr.members.length === 0 && (
                  <li className="text-[13px] text-muted-foreground">
                    No members
                  </li>
                )}
              </ul>
            </Card>
          ))}
        </div>
      )}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && (
          <DialogContent title={c ? `Edit ${c.name}` : "New crew"}>
            <ActionForm
              action={saveCrewAction}
              onSuccess={() => setEditing(null)}
            >
              <DialogBody>
                <FormError />
                {c && <input type="hidden" name="id" value={c.id} />}
                <div className="grid grid-cols-[1fr_auto] gap-3">
                  <TextField
                    name="name"
                    label="Crew name"
                    defaultValue={c?.name ?? ""}
                    required
                  />
                  <TextField
                    name="color"
                    label="Color"
                    type="color"
                    defaultValue={c?.color ?? "#0e7490"}
                    className="w-24"
                  />
                </div>
                <fieldset>
                  <legend className="mb-1.5 text-[13px] font-medium">
                    Members
                  </legend>
                  <div className="grid gap-1.5 sm:grid-cols-2">
                    {members.map((m) => (
                      <label
                        key={m.userId}
                        className="flex items-center gap-2 rounded-md border border-border px-2.5 py-1.5 text-[13.5px]"
                      >
                        <Checkbox
                          name="memberIds[]"
                          value={m.userId}
                          defaultChecked={c?.members.some(
                            (x) => x.userId === m.userId,
                          )}
                        />{" "}
                        {m.name}
                      </label>
                    ))}
                  </div>
                </fieldset>
                <SelectField
                  name="leadId"
                  label="Crew lead"
                  defaultValue={c?.members.find((m) => m.isLead)?.userId ?? ""}
                >
                  <option value="">None</option>
                  {members.map((m) => (
                    <option key={m.userId} value={m.userId}>
                      {m.name}
                    </option>
                  ))}
                </SelectField>
              </DialogBody>
              <DialogFooter>
                <Button
                  type="button"
                  variant="ghost"
                  onClick={() => setEditing(null)}
                >
                  Cancel
                </Button>
                <SubmitButton>Save crew</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
