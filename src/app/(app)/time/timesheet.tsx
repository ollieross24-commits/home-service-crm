"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Check, Lock, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextField } from "@/components/form-fields";
import { Card, CardHeader } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { approveAction, saveEntryAction } from "./actions";

type Row = { id: string; userId: string; name: string; day: string; inText: string; outText: string; inLocal: string; outLocal: string; breakMinutes: number; minutes: number; open: boolean; approved: boolean; locked: boolean; source: string; note: string | null };

const h = (m: number) => `${Math.floor(m / 60)}:${String(m % 60).padStart(2, "0")}`;

export function Timesheet({ rows, manager, members }: { rows: Row[]; tz: string; manager: boolean; members: { userId: string; name: string }[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Row | "new" | null>(null);
  const [pending, start] = useTransition();
  const e = editing === "new" ? null : editing;
  const totals = new Map<string, { name: string; minutes: number }>();
  for (const r of rows) totals.set(r.userId, { name: r.name, minutes: (totals.get(r.userId)?.minutes ?? 0) + r.minutes });
  const unapproved = rows.filter((r) => !r.approved && !r.open).map((r) => r.id);
  return (
    <Card>
      <CardHeader
        title="Timesheet"
        description={[...totals.values()].map((t) => `${t.name}: ${h(t.minutes)}`).join(" · ") || "No time this week"}
        actions={
          manager && (
            <>
              {unapproved.length > 0 && (
                <Button
                  size="sm"
                  variant="secondary"
                  loading={pending}
                  onClick={() =>
                    start(async () => {
                      const r = await approveAction(unapproved);
                      r.ok ? toast.success(`${unapproved.length} entries approved`) : toast.error(r.message);
                      router.refresh();
                    })
                  }
                >
                  <Check /> Approve {unapproved.length}
                </Button>
              )}
              <Button size="sm" onClick={() => setEditing("new")}>
                <Plus /> Add time
              </Button>
            </>
          )
        }
      />
      {rows.length === 0 ? (
        <EmptyState title="No time recorded this week" />
      ) : (
        <Table>
          <THead>
            <TR>
              {manager && <TH>Person</TH>}
              <TH>Day</TH>
              <TH>In</TH>
              <TH>Out</TH>
              <TH className="hidden sm:table-cell text-right">Break</TH>
              <TH className="text-right">Paid</TH>
              <TH>Status</TH>
              {manager && <TH className="w-10" />}
            </TR>
          </THead>
          <TBody>
            {rows.map((r) => (
              <TR key={r.id}>
                {manager && <TD className="font-medium">{r.name}</TD>}
                <TD className="whitespace-nowrap">{r.day}</TD>
                <TD className="tabular">{r.inText}</TD>
                <TD className="tabular">{r.outText}</TD>
                <TD className="hidden text-right tabular text-muted-foreground sm:table-cell">{r.breakMinutes}m</TD>
                <TD className="text-right tabular font-medium">{r.open ? "…" : h(r.minutes)}</TD>
                <TD>
                  {r.locked ? (
                    <Badge>
                      <Lock className="size-3" /> Paid
                    </Badge>
                  ) : r.open ? (
                    <Badge tone="success">On the clock</Badge>
                  ) : r.approved ? (
                    <Badge tone="primary">Approved</Badge>
                  ) : (
                    <Badge tone="warning">Needs approval</Badge>
                  )}
                  {r.source === "manual" && <span className="ml-1 text-[11.5px] text-muted-foreground">manual</span>}
                </TD>
                {manager && (
                  <TD>
                    {!r.locked && !r.open && (
                      <Button variant="ghost" size="icon-sm" aria-label="Edit time" onClick={() => setEditing(r)}>
                        <Pencil />
                      </Button>
                    )}
                  </TD>
                )}
              </TR>
            ))}
          </TBody>
        </Table>
      )}
      <Dialog open={!!editing} onOpenChange={(o) => !o && setEditing(null)}>
        {editing && (
          <DialogContent title={e ? `Edit time · ${e.name}` : "Add time"}>
            <ActionForm action={saveEntryAction} onSuccess={() => setEditing(null)}>
              <DialogBody>
                <FormError />
                {e && <input type="hidden" name="id" value={e.id} />}
                {e ? (
                  <input type="hidden" name="userId" value={e.userId} />
                ) : (
                  <SelectField name="userId" label="Person" required>
                    {members.map((m) => (
                      <option key={m.userId} value={m.userId}>
                        {m.name}
                      </option>
                    ))}
                  </SelectField>
                )}
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextField name="clockInAt" label="Clock in" type="datetime-local" defaultValue={e?.inLocal ?? ""} required />
                  <TextField name="clockOutAt" label="Clock out" type="datetime-local" defaultValue={e?.outLocal ?? ""} required />
                  <TextField name="breakMinutes" label="Unpaid break (minutes)" type="number" min={0} defaultValue={e?.breakMinutes ?? 0} />
                  <TextField name="note" label="Note" defaultValue={e?.note ?? ""} />
                </div>
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
                <SubmitButton>Save</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
    </Card>
  );
}
