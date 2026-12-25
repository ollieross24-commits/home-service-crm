"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import {
  CalendarClock,
  CheckCircle2,
  MoreHorizontal,
  Navigation,
  Pencil,
  Play,
  Plus,
  RotateCcw,
  Trash2,
  XCircle,
  CalendarX,
} from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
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
import { HistoryItem } from "@/components/history-item";
import { Checkbox } from "@/components/ui/switch";
import { Input, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Alert, Avatar } from "@/components/ui/misc";
import {
  LineItemsEditor,
  toPayloadDiscount,
  toPayloadItems,
  type EditorDiscount,
  type EditorItem,
  type EditorService,
} from "@/components/crm/line-items-editor";
import { localInputToIso } from "@/lib/tz-input";
import { cn } from "@/lib/utils";
import type { ActionState } from "@/lib/action-state";
import {
  addChecklistAction,
  deleteJobAction,
  scheduleJobAction,
  toggleChecklistAction,
  transitionAction,
  unscheduleJobAction,
  updateJobAction,
} from "../actions";
import { ScheduleFields, type Crew, type Member } from "../schedule-fields";
import { WxChip, WxCredit, WxWarning } from "@/components/crm/weather";
import type { WxView } from "@/lib/weather";

function useRun() {
  const router = useRouter();
  const [pending, start] = useTransition();
  return {
    pending,
    run: (fn: () => Promise<ActionState | void>, onOk?: () => void) =>
      start(async () => {
        const r = await fn();
        if (r && r.ok === false) toast.error(r.message ?? "Failed");
        else {
          if (r?.message) toast.success(r.message);
          onOk?.();
        }
        router.refresh();
      }),
  };
}

function getLocation(): Promise<{ lat: number; lng: number } | null> {
  if (typeof navigator === "undefined" || !navigator.geolocation)
    return Promise.resolve(null);
  return new Promise((resolve) =>
    navigator.geolocation.getCurrentPosition(
      (p) => resolve({ lat: p.coords.latitude, lng: p.coords.longitude }),
      () => resolve(null),
      { timeout: 4000, maximumAge: 60000 },
    ),
  );
}

export function JobStatusActions({
  jobId,
  status,
  canEdit,
  canDelete,
  history,
}: {
  jobId: string;
  status: string;
  canEdit: boolean;
  canDelete: boolean;
  history: boolean;
}) {
  const { run, pending } = useRun();
  const [cancelOpen, setCancelOpen] = useState(false);
  const [reason, setReason] = useState("");
  const go = (to: "en_route" | "started" | "completed" | "scheduled") =>
    run(async () =>
      transitionAction(jobId, to, undefined, await getLocation()),
    );
  const upcoming = ["scheduled", "rescheduled"].includes(status);
  return (
    <div className="flex flex-wrap gap-2">
      {upcoming && (
        <Button
          variant="secondary"
          size="lg"
          loading={pending}
          onClick={() => go("en_route")}
        >
          <Navigation /> On my way
        </Button>
      )}
      {(upcoming || status === "en_route") && (
        <Button size="lg" loading={pending} onClick={() => go("started")}>
          <Play /> Start job
        </Button>
      )}
      {status === "started" && (
        <Button size="lg" loading={pending} onClick={() => go("completed")}>
          <CheckCircle2 /> Complete job
        </Button>
      )}
      {(canEdit || canDelete || history) && (
        <Dropdown>
          <DropdownTrigger asChild>
            <Button
              variant="secondary"
              size={"icon"}
              aria-label="More job actions"
              className="h-11 w-11"
            >
              <MoreHorizontal />
            </Button>
          </DropdownTrigger>
          <DropdownContent>
            {canEdit && status === "completed" && (
              <DropdownItem
                onSelect={() => run(() => transitionAction(jobId, "started"))}
              >
                <RotateCcw /> Reopen job
              </DropdownItem>
            )}
            {canEdit && status === "en_route" && (
              <DropdownItem onSelect={() => go("scheduled")}>
                <RotateCcw /> Undo &quot;on my way&quot;
              </DropdownItem>
            )}
            {canEdit && !["completed", "cancelled"].includes(status) && (
              <DropdownItem
                className="text-danger"
                onSelect={() => setCancelOpen(true)}
              >
                <XCircle /> Cancel job
              </DropdownItem>
            )}
            {history && <HistoryItem record={`jobs:${jobId}`} />}
            {canDelete && status !== "completed" && (
              <>
                <DropdownSeparator />
                <DropdownItem
                  className="text-danger"
                  onSelect={() =>
                    confirm(
                      "Delete this job? It will disappear from the calendar.",
                    ) && run(() => deleteJobAction(jobId))
                  }
                >
                  <Trash2 /> Delete
                </DropdownItem>
              </>
            )}
          </DropdownContent>
        </Dropdown>
      )}
      <Dialog open={cancelOpen} onOpenChange={setCancelOpen}>
        <DialogContent
          title="Cancel job"
          description="The crew's time is freed up. The job stays in the customer's history."
        >
          <DialogBody>
            <Field label="Reason">
              <Textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={2}
                placeholder="Rain, customer request…"
              />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setCancelOpen(false)}>
              Keep job
            </Button>
            <Button
              variant="danger"
              loading={pending}
              onClick={() =>
                run(
                  () => transitionAction(jobId, "cancelled", reason),
                  () => setCancelOpen(false),
                )
              }
            >
              Cancel job
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

export function ScheduleCard({
  job,
  when,
  initialLocal,
  assignees,
  crewName,
  members,
  crews,
  tz,
  interval,
  canSchedule,
  weather,
}: {
  job: {
    id: string;
    status: string;
    startsAt: string | null;
    endsAt: string | null;
    crewId: string | null;
  };
  when: string | null;
  initialLocal: string;
  assignees: { userId: string; name: string }[];
  crewName: string | null;
  members: Member[];
  crews: Crew[];
  tz: string;
  interval: number;
  canSchedule: boolean;
  /** The forecast over the booked hours, when the visit is within the week ahead. */
  weather?: WxView | null;
}) {
  const { run, pending } = useRun();
  const [open, setOpen] = useState(false);
  const duration =
    job.startsAt && job.endsAt
      ? (new Date(job.endsAt).getTime() - new Date(job.startsAt).getTime()) /
        60000
      : 120;
  const [v, setV] = useState({
    local: initialLocal,
    duration,
    assigneeIds: assignees.map((a) => a.userId),
    crewId: job.crewId,
  });
  const [err, setErr] = useState<{ msg: string; overridable: boolean } | null>(
    null,
  );
  const movable = !["completed", "started", "en_route"].includes(job.status);
  const save = (override: boolean) =>
    run(async () => {
      const iso = localInputToIso(v.local, tz);
      if (!iso)
        return { ok: false, message: "Choose a start time", at: Date.now() };
      const r = await scheduleJobAction({
        id: job.id,
        startsAt: iso,
        durationMinutes: v.duration,
        assigneeIds: v.assigneeIds,
        crewId: v.crewId,
        override,
      });
      if (!r.ok)
        setErr({
          msg: r.message ?? "Failed",
          overridable: /book anyway/i.test(r.message ?? ""),
        });
      else {
        setErr(null);
        setOpen(false);
      }
      return r.ok ? r : { ...r, message: undefined, ok: null };
    });
  return (
    <Card>
      <CardHeader
        title="Schedule"
        actions={
          canSchedule &&
          movable && (
            <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
              <CalendarClock /> {job.startsAt ? "Reschedule" : "Schedule"}
            </Button>
          )
        }
      />
      <CardBody className="space-y-2 text-[13.5px]">
        {when ? (
          <p className="font-medium">{when}</p>
        ) : (
          <p className="text-muted-foreground">Not scheduled yet.</p>
        )}
        {crewName && <p className="text-muted-foreground">Crew: {crewName}</p>}
        {weather &&
          (weather.verdict.level === "ok" ? (
            <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-muted-foreground">
              Forecast <WxChip view={weather} label />
              <WxCredit className="ml-auto" />
            </p>
          ) : (
            <>
              <WxWarning view={weather}>
                {canSchedule && movable && (
                  <button
                    type="button"
                    onClick={() => setOpen(true)}
                    className="mt-1 font-medium underline underline-offset-2 hover:no-underline"
                  >
                    Find a better time
                  </button>
                )}
              </WxWarning>
              <WxCredit className="block text-right" />
            </>
          ))}
        {canSchedule && job.startsAt && movable && (
          <Button
            variant="ghost"
            size="sm"
            onClick={() =>
              confirm("Move this job back to unscheduled?") &&
              run(() => unscheduleJobAction(job.id))
            }
          >
            <CalendarX /> Unschedule
          </Button>
        )}
      </CardBody>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent
          title={job.startsAt ? "Reschedule job" : "Schedule job"}
          size="lg"
        >
          <DialogBody>
            {err && (
              <Alert tone="danger">
                {err.msg}
                {err.overridable && (
                  <div className="mt-2">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => save(true)}
                    >
                      Book anyway
                    </Button>
                  </div>
                )}
              </Alert>
            )}
            <ScheduleFields
              value={v}
              onChange={setV}
              members={members}
              crews={crews}
              interval={interval}
              weather={{ jobId: job.id }}
            />
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button loading={pending} onClick={() => save(false)}>
              Save
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </Card>
  );
}

export function Checklist({
  jobId,
  items,
  canEdit,
}: {
  jobId: string;
  items: { id: string; label: string; done: boolean }[];
  canEdit: boolean;
}) {
  const { run } = useRun();
  const [label, setLabel] = useState("");
  const done = items.filter((i) => i.done).length;
  return (
    <div className="space-y-2">
      {items.length > 0 && (
        <div className="mb-2 flex items-center gap-2 text-[12.5px] text-muted-foreground">
          <div className="h-1.5 flex-1 rounded bg-surface-2">
            <div
              className="h-1.5 rounded bg-success"
              style={{ width: `${(done / items.length) * 100}%` }}
            />
          </div>
          {done}/{items.length}
        </div>
      )}
      {items.length === 0 && (
        <p className="text-[13.5px] text-muted-foreground">
          No checklist for this job.
        </p>
      )}
      <ul className="space-y-1">
        {items.map((i) => (
          <li key={i.id}>
            <label
              className={cn(
                "flex min-h-10 items-center gap-3 rounded-md px-2 text-[14px] hover:bg-surface-2",
                i.done && "text-muted-foreground line-through",
              )}
            >
              <Checkbox
                className="size-5"
                checked={i.done}
                disabled={!canEdit}
                onCheckedChange={(v) =>
                  run(() => toggleChecklistAction(jobId, i.id, v === true))
                }
              />
              {i.label}
            </label>
          </li>
        ))}
      </ul>
      {canEdit && (
        <form
          className="flex gap-2 pt-1"
          onSubmit={(e) => {
            e.preventDefault();
            if (!label.trim()) return;
            run(
              () => addChecklistAction(jobId, label),
              () => setLabel(""),
            );
          }}
        >
          <Input
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="Add a checklist item"
            aria-label="New checklist item"
          />
          <Button
            type="submit"
            variant="secondary"
            size="icon"
            aria-label="Add item"
          >
            <Plus />
          </Button>
        </form>
      )}
    </div>
  );
}

export function EditServicesButton({
  jobId,
  services,
  defaultTaxBps,
  initial,
}: {
  jobId: string;
  services: EditorService[];
  defaultTaxBps: number | null;
  initial: {
    title: string;
    addressId: string | null;
    instructions: string;
    internalNotes: string;
    indicators: string[];
    salespersonId: string | null;
    items: EditorItem[];
    discount: EditorDiscount;
  };
}) {
  const { run, pending } = useRun();
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState(initial.items);
  const [discount, setDiscount] = useState(initial.discount);
  const [title, setTitle] = useState(initial.title);
  const [instructions, setInstructions] = useState(initial.instructions);
  const [internal, setInternal] = useState(initial.internalNotes);
  return (
    <>
      <Button size="sm" variant="secondary" onClick={() => setOpen(true)}>
        <Pencil /> Edit
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent title="Edit job" size="xl">
          <DialogBody>
            <Field label="Title">
              <Input value={title} onChange={(e) => setTitle(e.target.value)} />
            </Field>
            <LineItemsEditor
              items={items}
              onChange={setItems}
              services={services}
              discount={discount}
              onDiscountChange={setDiscount}
              defaultTaxBps={defaultTaxBps}
              allowOptional={false}
            />
            <div className="grid gap-3 sm:grid-cols-2">
              <Field label="Instructions for the crew">
                <Textarea
                  value={instructions}
                  onChange={(e) => setInstructions(e.target.value)}
                  rows={3}
                />
              </Field>
              <Field label="Internal notes">
                <Textarea
                  value={internal}
                  onChange={(e) => setInternal(e.target.value)}
                  rows={3}
                />
              </Field>
            </div>
          </DialogBody>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button
              loading={pending}
              onClick={() =>
                run(
                  () =>
                    updateJobAction(jobId, {
                      title,
                      addressId: initial.addressId,
                      items: toPayloadItems(items),
                      discount: toPayloadDiscount(discount),
                      instructions,
                      internalNotes: internal,
                      salespersonId: initial.salespersonId,
                      indicators: initial.indicators,
                    }),
                  () => setOpen(false),
                )
              }
            >
              Save job
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

export { Avatar };
