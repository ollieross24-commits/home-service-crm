"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, Pencil, Plus } from "lucide-react";
import { toast } from "sonner";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { SelectField, TextAreaField, TextField } from "@/components/form-fields";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Badge, Dot } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/switch";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { saveChecklistAction, saveFieldAction, saveIndicatorAction, saveSourceAction, saveStageAction, toggleSourceAction } from "../catalog-actions";

type Source = { id: string; name: string; active: boolean; isSystem: boolean };
type Stage = { id: string; name: string; color: string; kind: string };
type FieldDef = { id: string; entity: string; label: string; type: string; options: string[]; required: boolean; active: boolean };
type Checklist = { id: string; name: string; items: string[]; serviceId: string | null; active: boolean };
type Indicator = { id: string; name: string; color: string; active: boolean };

type Editing =
  | { kind: "source"; v?: Source }
  | { kind: "stage"; v?: Stage }
  | { kind: "field"; v?: FieldDef }
  | { kind: "checklist"; v?: Checklist }
  | { kind: "indicator"; v?: Indicator }
  | null;

export function Customization(p: { canEdit: boolean; sources: Source[]; stages: Stage[]; fields: FieldDef[]; checklists: Checklist[]; indicators: Indicator[]; services: { id: string; name: string }[] }) {
  const router = useRouter();
  const [editing, setEditing] = useState<Editing>(null);
  const [, start] = useTransition();
  const close = () => setEditing(null);
  const add = (kind: NonNullable<Editing>["kind"]) =>
    p.canEdit && (
      <Button size="sm" variant="secondary" onClick={() => setEditing({ kind } as Editing)}>
        <Plus /> Add
      </Button>
    );
  const edit = (e: Editing) =>
    p.canEdit && (
      <Button variant="ghost" size="icon-sm" aria-label="Edit" onClick={() => setEditing(e)}>
        <Pencil />
      </Button>
    );
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader title="Lead sources" description="Where customers come from. Used on leads, customers and reports." actions={add("source")} />
        <CardBody className="flex flex-wrap gap-2">
          {p.sources.map((s) => (
            <span key={s.id} className={`inline-flex items-center gap-1 rounded-md border border-border px-2 py-1 text-[13px] ${s.active ? "" : "opacity-50"}`}>
              {s.name}
              {p.canEdit && (
                <button
                  type="button"
                  aria-label={s.active ? `Hide ${s.name}` : `Show ${s.name}`}
                  className="rounded p-0.5 text-muted-foreground hover:bg-surface-2"
                  onClick={() =>
                    start(async () => {
                      const r = await toggleSourceAction(s.id, s.name, !s.active);
                      if (!r.ok) toast.error(r.message);
                      router.refresh();
                    })
                  }
                >
                  {s.active ? <EyeOff className="size-3.5" /> : <Eye className="size-3.5" />}
                </button>
              )}
            </span>
          ))}
        </CardBody>
      </Card>

      <Card>
        <CardHeader title="Lead pipeline" description="The stages on the leads board, in order." actions={add("stage")} />
        <ul className="divide-y divide-border">
          {p.stages.map((s) => (
            <li key={s.id} className="flex items-center gap-2 px-5 py-2 text-[13.5px]">
              <Dot color={s.color} /> <span className="flex-1">{s.name}</span>
              {s.kind !== "open" && <Badge tone={s.kind === "won" ? "success" : "neutral"}>{s.kind}</Badge>}
              {edit({ kind: "stage", v: s })}
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <CardHeader title="Custom fields" description="Extra information you want to track on customers, leads or jobs." actions={add("field")} />
        {p.fields.length === 0 ? (
          <CardBody className="text-[13.5px] text-muted-foreground">No custom fields yet.</CardBody>
        ) : (
          <ul className="divide-y divide-border">
            {p.fields.map((f) => (
              <li key={f.id} className={`flex items-center gap-2 px-5 py-2 text-[13.5px] ${f.active ? "" : "opacity-50"}`}>
                <Badge>{f.entity}</Badge>
                <span className="flex-1">
                  {f.label} <span className="text-muted-foreground">· {f.type}</span>
                </span>
                {f.required && <Badge tone="warning">Required</Badge>}
                {edit({ kind: "field", v: f })}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <Card>
        <CardHeader title="Job checklists" description="Added to jobs automatically when they include the linked service." actions={add("checklist")} />
        <ul className="divide-y divide-border">
          {p.checklists.map((c) => (
            <li key={c.id} className="flex items-center gap-2 px-5 py-2 text-[13.5px]">
              <span className="flex-1">
                {c.name} <span className="text-muted-foreground">· {c.items.length} items{c.serviceId ? ` · ${p.services.find((s) => s.id === c.serviceId)?.name ?? ""}` : ""}</span>
              </span>
              {edit({ kind: "checklist", v: c })}
            </li>
          ))}
        </ul>
      </Card>

      <Card>
        <CardHeader title="Job indicators" description="Flags shown on jobs, like gate codes or pets." actions={add("indicator")} />
        <CardBody className="flex flex-wrap gap-2">
          {p.indicators.map((i) => (
            <button key={i.id} type="button" disabled={!p.canEdit} onClick={() => setEditing({ kind: "indicator", v: i })} className="inline-flex items-center gap-1.5 rounded-md border border-border px-2 py-1 text-[13px] hover:bg-surface-2">
              <Dot color={i.color} /> {i.name}
            </button>
          ))}
        </CardBody>
      </Card>

      <Dialog open={!!editing} onOpenChange={(o) => !o && close()}>
        {editing && (
          <DialogContent title={`${editing.v ? "Edit" : "Add"} ${{ source: "lead source", stage: "stage", field: "custom field", checklist: "checklist", indicator: "indicator" }[editing.kind]}`}>
            <ActionForm
              action={{ source: saveSourceAction, stage: saveStageAction, field: saveFieldAction, checklist: saveChecklistAction, indicator: saveIndicatorAction }[editing.kind]}
              onSuccess={close}
            >
              <DialogBody>
                <FormError />
                {editing.v && <input type="hidden" name="id" value={editing.v.id} />}
                {editing.kind === "source" && <TextField name="name" label="Name" defaultValue={editing.v?.name ?? ""} required />}
                {editing.kind === "stage" && (
                  <>
                    <TextField name="name" label="Name" defaultValue={editing.v?.name ?? ""} required />
                    <TextField name="color" label="Color" type="color" defaultValue={editing.v?.color ?? "#3b82f6"} className="w-32" />
                    <SelectField name="kind" label="Type" defaultValue={editing.v?.kind ?? "open"}>
                      <option value="open">Open (in progress)</option>
                      <option value="won">Won</option>
                      <option value="lost">Lost</option>
                    </SelectField>
                  </>
                )}
                {editing.kind === "field" && (
                  <>
                    <SelectField name="entity" label="Applies to" defaultValue={editing.v?.entity ?? "customer"} disabled={!!editing.v}>
                      <option value="customer">Customers</option>
                      <option value="lead">Leads</option>
                      <option value="job">Jobs</option>
                    </SelectField>
                    {editing.v && <input type="hidden" name="entity" value={editing.v.entity} />}
                    <TextField name="label" label="Label" defaultValue={editing.v?.label ?? ""} required />
                    <SelectField name="type" label="Type" defaultValue={editing.v?.type ?? "text"}>
                      <option value="text">Text</option>
                      <option value="number">Number</option>
                      <option value="date">Date</option>
                      <option value="select">Dropdown</option>
                      <option value="checkbox">Checkbox</option>
                    </SelectField>
                    <TextField name="options" label="Dropdown options" defaultValue={editing.v?.options.join(", ") ?? ""} hint="Comma-separated, for dropdowns." />
                    <label className="flex items-center gap-2 text-[13.5px]">
                      <Checkbox name="required" defaultChecked={editing.v?.required ?? false} /> Required
                    </label>
                    <label className="flex items-center gap-2 text-[13.5px]">
                      <Checkbox name="active" defaultChecked={editing.v?.active ?? true} /> Active
                    </label>
                  </>
                )}
                {editing.kind === "checklist" && (
                  <>
                    <TextField name="name" label="Name" defaultValue={editing.v?.name ?? ""} required />
                    <SelectField name="serviceId" label="Add automatically for" defaultValue={editing.v?.serviceId ?? ""}>
                      <option value="">No service (add manually)</option>
                      {p.services.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.name}
                        </option>
                      ))}
                    </SelectField>
                    <TextAreaField name="items" label="Items (one per line)" defaultValue={editing.v?.items.join("\n") ?? ""} rows={8} required />
                    <label className="flex items-center gap-2 text-[13.5px]">
                      <Checkbox name="active" defaultChecked={editing.v?.active ?? true} /> Active
                    </label>
                  </>
                )}
                {editing.kind === "indicator" && (
                  <>
                    <TextField name="name" label="Name" defaultValue={editing.v?.name ?? ""} required />
                    <TextField name="color" label="Color" type="color" defaultValue={editing.v?.color ?? "#f59e0b"} className="w-32" />
                    <label className="flex items-center gap-2 text-[13.5px]">
                      <Checkbox name="active" defaultChecked={editing.v?.active ?? true} /> Active
                    </label>
                  </>
                )}
              </DialogBody>
              <DialogFooter>
                <Button type="button" variant="ghost" onClick={close}>
                  Cancel
                </Button>
                <SubmitButton>Save</SubmitButton>
              </DialogFooter>
            </ActionForm>
          </DialogContent>
        )}
      </Dialog>
    </div>
  );
}
