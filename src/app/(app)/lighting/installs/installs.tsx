"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { CalendarPlus } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { Input } from "@/components/ui/input";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { INSTALL_STATUS_LABEL, LIGHT_OWNERSHIP, OWNERSHIP_LABEL, seasonLabel, type InstallStatus, type LightOwnership } from "@/lib/lighting";
import { createTakedownsAction, updateInstallAction } from "../actions";
import { formatDay } from "@/lib/dates";

type Install = {
  id: string;
  customerId: string;
  kind: string;
  ownership: string;
  storage: string | null;
  details: string | null;
  feet: number | null;
  installedOn: string | null;
  warrantyUntil: string | null;
  controller: string | null;
  notes: string | null;
};
type Job = { id: string; number: number; status: string; startsAt: string | null } | null;
type Row = { install: Install; customerName: string; installJob: Job; takedownJob: Job; status: InstallStatus };

const TONE: Record<InstallStatus, "neutral" | "warning" | "info" | "success"> = { planned: "neutral", installed: "warning", takedown_booked: "info", taken_down: "success", permanent: "success" };
const jobText = (j: Job) => (j ? `#${j.number}${j.startsAt ? ` · ${new Date(j.startsAt).toLocaleDateString("en-CA", { month: "short", day: "numeric" })}` : " · not scheduled"}` : "—");

export function Installs({ season, seasons, rows, permanent, canEdit, canCreate }: { season: number; seasons: number[]; rows: Row[]; permanent: { install: Install; customerName: string }[]; canEdit: boolean; canCreate: boolean }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Install | null>(null);
  const needing = rows.filter((r) => !r.takedownJob);
  const [busy, setBusy] = useState(false);

  const makeTakedowns = async (ids: string[]) => {
    setBusy(true);
    const r = await createTakedownsAction(ids);
    setBusy(false);
    if (!r.ok) return toast.error(r.message);
    toast.success(`${r.made} takedown job${r.made === 1 ? "" : "s"} made. Schedule them from the calendar.`);
    router.refresh();
  };

  return (
    <div className="space-y-4">
      {editing && <EditInstall install={editing} onClose={() => setEditing(null)} />}
      <Card>
        <CardHeader
          title={`Season ${seasonLabel(season)}`}
          description="Install jobs with Christmas Lights on them show up here by themselves."
          actions={
            <div className="flex flex-wrap items-center gap-2">
              <select aria-label="Season" value={season} onChange={(e) => router.push(`/lighting/installs?season=${e.target.value}`)} className="rounded-md border border-border bg-surface px-2 py-1 text-small">
                {seasons.map((s) => (
                  <option key={s} value={s}>
                    {seasonLabel(s)}
                  </option>
                ))}
              </select>
              {canCreate && needing.length > 0 && (
                <Button type="button" size="sm" disabled={busy} onClick={() => makeTakedowns(needing.map((r) => r.install.id))}>
                  <CalendarPlus /> Make {needing.length} takedown job{needing.length === 1 ? "" : "s"}
                </Button>
              )}
            </div>
          }
        />
        {rows.length === 0 ? (
          <EmptyState title="No installs this season" description="Book jobs with the Christmas Lights service and they're listed here, ready for their takedown." />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Customer</TH>
                <TH>Status</TH>
                <TH className="hidden md:table-cell">Install</TH>
                <TH className="hidden md:table-cell">Takedown</TH>
                <TH className="hidden sm:table-cell">Lights</TH>
                <TH className="text-right">
                  <span className="sr-only">Actions</span>
                </TH>
              </TR>
            </THead>
            <TBody>
              {rows.map((r) => (
                <TR key={r.install.id}>
                  <TD>
                    <Link href={`/customers/${r.install.customerId}`} className="font-medium hover:underline">
                      {r.customerName}
                    </Link>
                    {r.install.details && <div className="text-small text-muted-foreground">{r.install.details}</div>}
                  </TD>
                  <TD>
                    <Badge tone={TONE[r.status]}>{INSTALL_STATUS_LABEL[r.status]}</Badge>
                  </TD>
                  <TD className="hidden md:table-cell">{r.installJob ? <Link href={`/jobs/${r.installJob.id}`} className="hover:underline">{jobText(r.installJob)}</Link> : "—"}</TD>
                  <TD className="hidden md:table-cell">{r.takedownJob ? <Link href={`/jobs/${r.takedownJob.id}`} className="hover:underline">{jobText(r.takedownJob)}</Link> : "—"}</TD>
                  <TD className="hidden text-small sm:table-cell">
                    {OWNERSHIP_LABEL[(r.install.ownership as LightOwnership) ?? "rented"]}
                    {r.install.feet ? ` · ${r.install.feet} ft` : ""}
                    {r.install.storage && <div className="text-muted-foreground">Stored: {r.install.storage}</div>}
                  </TD>
                  <TD className="whitespace-nowrap text-right">
                    {canCreate && !r.takedownJob && (
                      <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => makeTakedowns([r.install.id])} aria-label={`Make takedown for ${r.customerName}`}>
                        Takedown
                      </Button>
                    )}
                    {canEdit && (
                      <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(r.install)} aria-label={`Edit lights for ${r.customerName}`}>
                        Edit
                      </Button>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>

      <Card>
        <CardHeader title="Permanent systems" description="Installed systems with their warranty, for service calls and check-ins." />
        {permanent.length === 0 ? (
          <CardBody className="text-body text-muted-foreground">None yet. Jobs with the Permanent Lighting Install service are recorded here.</CardBody>
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>Customer</TH>
                <TH>Installed</TH>
                <TH>Warranty until</TH>
                <TH className="hidden sm:table-cell">Controller</TH>
                <TH className="text-right">
                  <span className="sr-only">Actions</span>
                </TH>
              </TR>
            </THead>
            <TBody>
              {permanent.map((p) => (
                <TR key={p.install.id}>
                  <TD>
                    <Link href={`/customers/${p.install.customerId}`} className="font-medium hover:underline">
                      {p.customerName}
                    </Link>
                  </TD>
                  <TD>{formatDay(p.install.installedOn) ?? "—"}</TD>
                  <TD>{formatDay(p.install.warrantyUntil) ?? "—"}</TD>
                  <TD className="hidden sm:table-cell">{p.install.controller ?? "—"}</TD>
                  <TD className="text-right">
                    {canEdit && (
                      <Button type="button" size="sm" variant="ghost" onClick={() => setEditing(p.install)} aria-label={`Edit system for ${p.customerName}`}>
                        Edit
                      </Button>
                    )}
                  </TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}

function EditInstall({ install, onClose }: { install: Install; onClose: () => void }) {
  const router = useRouter();
  const [v, setV] = useState({
    ownership: install.ownership as LightOwnership,
    storage: install.storage ?? "",
    details: install.details ?? "",
    feet: install.feet?.toString() ?? "",
    installedOn: install.installedOn ?? "",
    warrantyUntil: install.warrantyUntil ?? "",
    controller: install.controller ?? "",
    notes: install.notes ?? "",
  });
  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setV({ ...v, [k]: e.target.value });
  const permanent = install.kind === "permanent";
  const save = async () => {
    const r = await updateInstallAction({ id: install.id, ...v, feet: v.feet ? Number(v.feet) : null, installedOn: v.installedOn || null, warrantyUntil: v.warrantyUntil || null });
    if (!r.ok) return toast.error(r.message);
    toast.success("Saved");
    onClose();
    router.refresh();
  };
  return (
    <Card>
      <CardHeader title={permanent ? "Permanent system" : "Lights for this house"} />
      <CardBody className="grid gap-3 text-body sm:grid-cols-2">
        <label>
          <span className="font-medium">Whose lights</span>
          <select value={v.ownership} onChange={set("ownership")} className="mt-1 block w-full rounded-md border border-border bg-surface px-2 py-1.5">
            {LIGHT_OWNERSHIP.map((o) => (
              <option key={o} value={o}>
                {OWNERSHIP_LABEL[o]}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="font-medium">Feet of lights</span>
          <Input value={v.feet} onChange={set("feet")} inputMode="numeric" className="mt-1" />
        </label>
        {permanent ? (
          <>
            <label>
              <span className="font-medium">Installed on</span>
              <Input type="date" value={v.installedOn} onChange={set("installedOn")} className="mt-1" />
            </label>
            <label>
              <span className="font-medium">Warranty until</span>
              <Input type="date" value={v.warrantyUntil} onChange={set("warrantyUntil")} className="mt-1" />
            </label>
            <label className="sm:col-span-2">
              <span className="font-medium">Controller or app</span>
              <Input value={v.controller} onChange={set("controller")} className="mt-1" placeholder="e.g. Gemstone, Govee, Oelo; Wi-Fi network" />
            </label>
          </>
        ) : (
          <>
            <label>
              <span className="font-medium">Stored in</span>
              <Input value={v.storage} onChange={set("storage")} className="mt-1" placeholder="Bin 14, shelf B" />
            </label>
            <label>
              <span className="font-medium">What goes up</span>
              <Input value={v.details} onChange={set("details")} className="mt-1" placeholder="Warm white C9, gutter clips, 2 timers" />
            </label>
          </>
        )}
        <label className="sm:col-span-2">
          <span className="font-medium">Notes</span>
          <Input value={v.notes} onChange={set("notes")} className="mt-1" />
        </label>
        <div className="flex gap-2 sm:col-span-2">
          <Button type="button" onClick={save}>
            Save
          </Button>
          <Button type="button" variant="ghost" onClick={onClose}>
            Cancel
          </Button>
        </div>
      </CardBody>
    </Card>
  );
}
