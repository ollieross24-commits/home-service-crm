"use client";
import { useTransition } from "react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Select } from "@/components/ui/input";
import { RunButton } from "@/components/run-button";
import { addStaffAction, changeStaffRoleAction, removeStaffAction } from "../actions";

const ROLES = [
  ["owner", "Owner"],
  ["admin", "Admin"],
  ["support", "Support"],
  ["viewer", "Viewer"],
] as const;

export function AddStaff({ canGiveOwner }: { canGiveOwner: boolean }) {
  return (
    <ActionForm action={addStaffAction} resetOnSuccess className="space-y-3">
      <FormError />
      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_12rem_auto] sm:items-end">
        <TextField name="email" label="Their Squall email" type="email" placeholder="name@example.com" required />
        <SelectField name="role" label="Role" defaultValue="support">
          {ROLES.filter(([r]) => canGiveOwner || (r !== "owner" && r !== "admin")).map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </SelectField>
        <SubmitButton>Add</SubmitButton>
      </div>
      <p className="text-[12.5px] text-muted-foreground">They need a Squall account first. They&apos;ll see Admin the next time they open Squall.</p>
    </ActionForm>
  );
}

export function StaffRow({ userId, role, canEdit, self }: { userId: string; role: string; canEdit: boolean; self: boolean }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-2">
      <Select
        aria-label="Role"
        value={role}
        disabled={!canEdit || pending}
        className="h-8 w-32"
        onChange={(e) =>
          start(async () => {
            const r = await changeStaffRoleAction(userId, e.target.value);
            if (r.ok) toast.success(r.message ?? "Saved");
            else toast.error(r.message ?? "Couldn't change it");
          })
        }
      >
        {ROLES.map(([v, l]) => (
          <option key={v} value={v}>
            {l}
          </option>
        ))}
      </Select>
      {canEdit && (
        <RunButton size="sm" variant="danger-ghost" run={() => removeStaffAction(userId)} confirm={self ? "Remove yourself from Squall staff? You'll lose access to Admin." : "Remove them from Squall staff?"}>
          Remove
        </RunButton>
      )}
    </div>
  );
}
