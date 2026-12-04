"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Copy, ExternalLink, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { EmptyState } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import type { FormField, FormSettings } from "@/server/db/schema";
import { deleteFormAction, saveFormAction } from "../actions";
import { FormPreview } from "./form-preview";

const TYPES: [FormField["type"], string][] = [
  ["text", "Short answer"], ["textarea", "Long answer"], ["email", "Email"], ["phone", "Phone"], ["number", "Number"], ["date", "Date"], ["select", "Dropdown"], ["checkboxes", "Checkboxes"], ["address", "Address"], ["photos", "Photos"],
];
const MAPS: [FormField["mapTo"], string][] = [
  ["fullName", "Name"], ["firstName", "First name"], ["lastName", "Last name"], ["company", "Company"], ["email", "Email"], ["phone", "Phone"], ["address", "Street address"], ["city", "Town"], ["postalCode", "Postal code"], ["services", "Services wanted"], ["message", "Notes"], ["none", "Add to notes as Q&A"],
];

type Props = {
  canEdit: boolean;
  form: { id: string; name: string; publicId: string; fields: FormField[]; settings: FormSettings; active: boolean };
  urls: { page: string; submit: string; script: string };
  sources: { key: string; name: string }[];
  submissions: { id: string; leadId: string | null; lead: string | null; at: string; page: string | null }[];
  orgName?: string;
};


export function FormBuilder({ canEdit, form, urls, sources, submissions, orgName = "us" }: Props) {
  const [backdrop, setBackdrop] = useState<"light" | "dark">("light");
  const [pending, start] = useTransition();
  const [name, setName] = useState(form.name);
  const [active, setActive] = useState(form.active);
  const [fields, setFields] = useState<FormField[]>(form.fields);
  const [s, setS] = useState<FormSettings>(form.settings);
  const set = (i: number, patch: Partial<FormField>) => setFields(fields.map((f, j) => (j === i ? { ...f, ...patch } : f)));
  const move = (i: number, d: -1 | 1) => {
    const n = [...fields];
    [n[i], n[i + d]] = [n[i + d], n[i]];
    setFields(n);
  };
  const addField = () => {
    let id = "question";
    for (let k = 2; fields.some((f) => f.id === id); k++) id = `question_${k}`;
    setFields([...fields, { id, label: "New question", type: "text", required: false, mapTo: "none" }]);
  };
  const scriptCode = `<div data-crm-form="${form.publicId}"></div>\n<script src="${urls.script}" async></script>`;
  const iframeCode = `<iframe src="${urls.page}?embed=1" title="${name}" style="width:100%;min-height:720px;border:0"></iframe>`;
  const hasPhotos = fields.some((f) => f.type === "photos");
  const htmlCode = `<form action="${urls.submit}" method="POST"${hasPhotos ? ' enctype="multipart/form-data"' : ""}>\n${fields
    .map((f) => (f.type === "textarea" ? `  <textarea name="${f.id}" placeholder="${f.label}"></textarea>` : f.type === "photos" ? `  <label>${f.label} <input type="file" name="${f.id}" accept="image/*" multiple></label>` : f.type === "checkboxes" ? (f.options ?? []).map((o) => `  <label><input type="checkbox" name="${f.id}[]" value="${o}"> ${o}</label>`).join("\n") : `  <input name="${f.id}" placeholder="${f.label}"${f.required ? " required" : ""}>`))
    .join("\n")}\n  <input type="text" name="_gotcha" style="display:none">\n  <button type="submit">${s.submitLabel || "Send"}</button>\n</form>`;
  // Meta fills {{campaign.name}} and {{ad.name}} in itself, so each lead shows which ad it came from.
  const adUrl = `${urls.page}?utm_source=facebook&utm_medium=paid&utm_campaign={{campaign.name}}&utm_content={{ad.name}}`;
  const copy = (t: string) => navigator.clipboard.writeText(t).then(() => toast.success("Copied"));
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title={name || "Untitled form"}
          description="Each question can fill a lead field (name, phone, email, address, services, notes). Anything else is added to the lead's notes."
          actions={
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-2 text-[13px]">
                <Switch checked={active} onCheckedChange={setActive} disabled={!canEdit} aria-label="Form is live" /> {active ? "Live" : "Off"}
              </label>
              <a href={urls.page} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-[13px] hover:bg-surface-2">
                <ExternalLink className="size-3.5" /> Preview
              </a>
            </div>
          }
        />
        <CardBody className="space-y-4">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Form name (internal)" htmlFor="fb-name">
              <Input id="fb-name" value={name} onChange={(e) => setName(e.target.value)} disabled={!canEdit} />
            </Field>
            <Field label="Title shown on the form" htmlFor="fb-title">
              <Input id="fb-title" value={s.title ?? ""} onChange={(e) => setS({ ...s, title: e.target.value })} disabled={!canEdit} />
            </Field>
          </div>
          <Field label="Intro text" htmlFor="fb-intro">
            <Textarea id="fb-intro" rows={2} value={s.intro ?? ""} onChange={(e) => setS({ ...s, intro: e.target.value })} disabled={!canEdit} />
          </Field>
          <div className="space-y-2">
            <p className="text-[13.5px] font-medium">Questions</p>
            {fields.map((f, i) => (
              <div key={i} className="space-y-2 rounded-lg border border-border p-3">
                <div className="flex flex-wrap items-center gap-2">
                  <Input aria-label={`Question ${i + 1} label`} value={f.label} onChange={(e) => set(i, { label: e.target.value })} className="h-8 min-w-48 flex-1" disabled={!canEdit} />
                  <Select aria-label={`Question ${i + 1} type`} value={f.type} onChange={(e) => set(i, { type: e.target.value as FormField["type"] })} className="h-8 w-36" disabled={!canEdit}>
                    {TYPES.map(([v, l]) => (
                      <option key={v} value={v}>
                        {l}
                      </option>
                    ))}
                  </Select>
                  {f.type === "photos" ? (
                    <span className="text-[12.5px] text-muted-foreground">Saved with the lead</span>
                  ) : (
                    <Select aria-label={`Question ${i + 1} goes to`} value={f.mapTo} onChange={(e) => set(i, { mapTo: e.target.value as FormField["mapTo"] })} className="h-8 w-44" disabled={!canEdit}>
                      {MAPS.map(([v, l]) => (
                        <option key={v} value={v}>
                          → {l}
                        </option>
                      ))}
                    </Select>
                  )}
                  <label className="flex items-center gap-1.5 text-[12.5px]">
                    <input type="checkbox" checked={f.required} onChange={(e) => set(i, { required: e.target.checked })} disabled={!canEdit} className="size-4 accent-[var(--primary)]" /> Required
                  </label>
                  {canEdit && (
                    <span className="ml-auto flex">
                      <Button size="icon-sm" variant="ghost" aria-label="Move up" disabled={i === 0} onClick={() => move(i, -1)}>
                        <ArrowUp />
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label="Move down" disabled={i === fields.length - 1} onClick={() => move(i, 1)}>
                        <ArrowDown />
                      </Button>
                      <Button size="icon-sm" variant="ghost" aria-label={`Remove ${f.label}`} onClick={() => setFields(fields.filter((_, j) => j !== i))}>
                        <Trash2 />
                      </Button>
                    </span>
                  )}
                </div>
                {(f.type === "select" || f.type === "checkboxes") && (
                  <Input aria-label={`Question ${i + 1} options`} placeholder="Options, separated by commas" value={(f.options ?? []).join(", ")} onChange={(e) => set(i, { options: e.target.value.split(",").map((x) => x.trim()).filter(Boolean) })} className="h-8" disabled={!canEdit} />
                )}
                <p className="text-[11.5px] text-subtle-foreground">Field name: {f.id}</p>
              </div>
            ))}
            {canEdit && (
              <Button size="sm" variant="secondary" onClick={addField}>
                <Plus /> Add question
              </Button>
            )}
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Button text" htmlFor="fb-submit">
              <Input id="fb-submit" value={s.submitLabel ?? ""} onChange={(e) => setS({ ...s, submitLabel: e.target.value })} placeholder="Send" disabled={!canEdit} />
            </Field>
            <Field label="Lead source" htmlFor="fb-source">
              <Select id="fb-source" value={s.sourceKey ?? "website"} onChange={(e) => setS({ ...s, sourceKey: e.target.value })} disabled={!canEdit}>
                {sources.map((x) => (
                  <option key={x.key} value={x.key}>
                    {x.name}
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Thank-you message" htmlFor="fb-success">
              <Input id="fb-success" value={s.successMessage ?? ""} onChange={(e) => setS({ ...s, successMessage: e.target.value })} placeholder="Thanks! We'll be in touch shortly." disabled={!canEdit} />
            </Field>
            <Field label="Or send people to this page after (optional)" htmlFor="fb-redirect">
              <Input id="fb-redirect" type="url" value={s.redirectUrl ?? ""} onChange={(e) => setS({ ...s, redirectUrl: e.target.value })} placeholder="https://yoursite.com/thank-you" disabled={!canEdit} />
            </Field>
            <Field label="Button colour" htmlFor="fb-color">
              <Input id="fb-color" type="color" value={s.accentColor || "#0f766e"} onChange={(e) => setS({ ...s, accentColor: e.target.value })} className="h-9 w-16 p-1" disabled={!canEdit} />
            </Field>
            <Field label="Look" htmlFor="fb-theme">
              <Select id="fb-theme" value={s.theme ?? "light"} onChange={(e) => setS({ ...s, theme: e.target.value as "light" })} disabled={!canEdit}>
                <option value="light">Light, for white or pale pages</option>
                <option value="dark">Dark, for dark pages</option>
              </Select>
            </Field>
            <Field label="Corners" htmlFor="fb-corners">
              <Select id="fb-corners" value={s.corners ?? "soft"} onChange={(e) => setS({ ...s, corners: e.target.value as "soft" })} disabled={!canEdit}>
                <option value="square">Square</option>
                <option value="soft">Slightly rounded</option>
                <option value="round">Round</option>
              </Select>
            </Field>
            <Field label="Font" htmlFor="fb-font">
              <Select id="fb-font" value={s.font ?? "site"} onChange={(e) => setS({ ...s, font: e.target.value as "site" })} disabled={!canEdit}>
                <option value="site">Same as my website</option>
                <option value="system">Clean sans-serif</option>
                <option value="serif">Classic serif</option>
              </Select>
            </Field>
            <Field label="Answer boxes" htmlFor="fb-fields">
              <Select id="fb-fields" value={s.fieldStyle ?? "outline"} onChange={(e) => setS({ ...s, fieldStyle: e.target.value as "outline" })} disabled={!canEdit}>
                <option value="outline">Outlined</option>
                <option value="filled">Filled</option>
                <option value="underline">Underlined</option>
              </Select>
            </Field>
            <label className="flex items-center gap-2 self-end pb-2 text-[13.5px]">
              <Switch checked={!!s.askConsent} onCheckedChange={(v) => setS({ ...s, askConsent: v })} disabled={!canEdit} aria-label="Ask for marketing consent" /> Ask for marketing consent (CASL)
            </label>
          </div>
          {canEdit && (
            <div className="flex flex-wrap justify-between gap-2 border-t border-border pt-3">
              <Button variant="ghost" className="text-danger" loading={pending} onClick={() => confirm("Delete this form? Leads it created are kept.") && start(async () => void (await deleteFormAction(form.id)))}>
                <Trash2 /> Delete form
              </Button>
              <Button
                loading={pending}
                onClick={() =>
                  start(async () => {
                    const r = await saveFormAction({ id: form.id, name, fields, settings: s, active });
                    r.ok ? toast.success(r.message) : toast.error(r.message);
                  })
                }
              >
                Save form
              </Button>
            </div>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader
          title="Preview"
          description="How the form looks on your website, with your changes. It's drawn right on your page, so visitors fill it in and send it without leaving your site."
          actions={
            <Select aria-label="Preview background" className="h-8 w-40 text-[13px]" value={backdrop} onChange={(e) => setBackdrop(e.target.value as "light")}>
              <option value="light">On a light page</option>
              <option value="dark">On a dark page</option>
            </Select>
          }
        />
        <CardBody>
          <FormPreview fields={fields} settings={s} orgName={orgName} backdrop={backdrop} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Put it on your website" description="Save first, then pick one. The form updates on your site automatically when you change it here (options 1 and 2)." />
        <CardBody className="space-y-4">
          {[
            ["1. Paste this where the form should go (recommended)", "Works on WordPress, Wix (Embed → Custom code), Squarespace (Code block), Shopify and plain HTML. The form appears in your page and sends without leaving it.", scriptCode],
            ["2. Or use an iframe", "For site builders that only allow iframes.", iframeCode],
            ["3. Or keep your own form design", `Point your existing form at this address. Field names must match the questions' field names. Visitors are taken to your thank-you page (or ours) after sending.`, htmlCode],
          ].map(([t, d, code]) => (
            <div key={t}>
              <p className="text-[13.5px] font-medium">{t}</p>
              <p className="mb-1.5 text-[12.5px] text-muted-foreground">{d}</p>
              <div className="relative">
                <pre className="max-h-48 overflow-auto rounded-lg bg-surface-2 p-3 pr-12 text-[11.5px]">{code}</pre>
                <Button size="icon-sm" variant="secondary" className="absolute right-2 top-2" aria-label={`Copy code: ${t}`} onClick={() => copy(code)}>
                  <Copy />
                </Button>
              </div>
            </div>
          ))}
          <p className="text-[12.5px] text-muted-foreground">
            Direct link: <a className="text-primary hover:underline" href={urls.page} target="_blank" rel="noreferrer">{urls.page}</a> · Developers can also POST JSON to <code>{urls.submit}</code>.
          </p>
        </CardBody>
      </Card>
      <Card>
        <CardHeader
          title="Use in Facebook and Instagram ads"
          description="Ads send people straight to this form. Every request lands in Leads, credited to Facebook or Instagram with the campaign and ad it came from."
        />
        <CardBody className="space-y-3 text-[13.5px]">
          <ol className="list-decimal space-y-1.5 pl-5">
            <li>In Meta Ads Manager, make a campaign with the Leads or Traffic goal, and choose Website as where people go.</li>
            <li>Paste this link as the ad&apos;s website URL. Leave the curly brackets as they are; Meta fills them in.</li>
          </ol>
          <div className="relative">
            <pre className="overflow-auto whitespace-pre-wrap break-all rounded-lg bg-surface-2 p-3 pr-12 text-[11.5px]">{adUrl}</pre>
            <Button size="icon-sm" variant="secondary" className="absolute right-2 top-2" aria-label="Copy ad link" onClick={() => copy(adUrl)}>
              <Copy />
            </Button>
          </div>
          <p className="text-muted-foreground">
            Add your Meta Pixel in{" "}
            <Link href="/settings/integrations" className="text-primary hover:underline">
              Settings, Integrations
            </Link>{" "}
            so Meta learns which clicks turned into leads and finds more people like them.
          </p>
        </CardBody>
      </Card>
      <Card>
        <CardHeader title={`Recent submissions · ${submissions.length}`} />
        {submissions.length === 0 ? (
          <EmptyState title="None yet" />
        ) : (
          <Table>
            <THead>
              <TR>
                <TH>When</TH>
                <TH>Lead</TH>
                <TH className="hidden md:table-cell">From page</TH>
              </TR>
            </THead>
            <TBody>
              {submissions.map((x) => (
                <TR key={x.id}>
                  <TD className="whitespace-nowrap">{x.at}</TD>
                  <TD>{x.leadId ? <Link href={`/leads/${x.leadId}`} className="text-primary hover:underline">{x.lead ?? "Lead"}</Link> : <Badge>deleted</Badge>}</TD>
                  <TD className="hidden max-w-72 truncate text-muted-foreground md:table-cell">{x.page ?? "—"}</TD>
                </TR>
              ))}
            </TBody>
          </Table>
        )}
      </Card>
    </div>
  );
}
