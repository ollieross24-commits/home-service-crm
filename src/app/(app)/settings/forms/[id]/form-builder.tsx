"use client";
import { useState, useTransition } from "react";
import { ArrowDown, ArrowUp, ExternalLink, Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { FormField, FormSettings } from "@/server/db/schema";
import { deleteFormAction, saveFormAction } from "../actions";
import { PopupCode } from "@/components/crm/popup-code";
import { DesignEditor } from "./design-editor";
import { FormPreview } from "./form-preview";
import { EMPTY_OFFER, HEARD_QUESTION, heardField } from "@/lib/ad-pages";
import { OfferEditor } from "./offer-editor";
import { AdLinkCard, CopyBlock, SubmissionsCard, type Submission } from "./parts";

const TYPES: [FormField["type"], string][] = [
  ["text", "Short answer"], ["textarea", "Long answer"], ["email", "Email"], ["phone", "Phone"], ["number", "Number"], ["date", "Date"], ["select", "Dropdown"], ["checkboxes", "Checkboxes"], ["address", "Address"], ["photos", "Photos"],
];
const MAPS: [FormField["mapTo"], string][] = [
  ["fullName", "Name"], ["firstName", "First name"], ["lastName", "Last name"], ["company", "Company"], ["email", "Email"], ["phone", "Phone"], ["address", "Street address"], ["city", "Town"], ["postalCode", "Postal code"], ["services", "Services wanted"], ["message", "Notes"], ["heardAbout", "How they heard about you"], ["none", "Add to notes as Q&A"],
];

type Props = {
  canEdit: boolean;
  form: { id: string; name: string; publicId: string; fields: FormField[]; settings: FormSettings; active: boolean };
  urls: { page: string; submit: string; script: string };
  sources: { key: string; name: string }[];
  submissions: Submission[];
  orgName?: string;
  orgPhone?: string | null;
};


export function FormBuilder({ canEdit, form, urls, sources, submissions, orgName = "us", orgPhone = null }: Props) {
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
  const addHeard = () => {
    let id = "heard_about";
    for (let k = 2; fields.some((f) => f.id === id); k++) id = `heard_about_${k}`;
    setFields([...fields, heardField(id)]);
  };
  const landing = s.kind === "landing";
  const scriptCode = `<div data-crm-form="${form.publicId}"></div>\n<script src="${urls.script}" async></script>`;
  const iframeCode = `<iframe src="${urls.page}?embed=1" title="${name}" style="width:100%;min-height:720px;border:0"></iframe>`;
  const hasPhotos = fields.some((f) => f.type === "photos");
  const htmlCode = `<form action="${urls.submit}" method="POST"${hasPhotos ? ' enctype="multipart/form-data"' : ""}>\n${fields
    .map((f) => (f.type === "textarea" ? `  <textarea name="${f.id}" placeholder="${f.label}"></textarea>` : f.type === "photos" ? `  <label>${f.label} <input type="file" name="${f.id}" accept="image/*" multiple></label>` : f.type === "checkboxes" ? (f.options ?? []).map((o) => `  <label><input type="checkbox" name="${f.id}[]" value="${o}"> ${o}</label>`).join("\n") : `  <input name="${f.id}" placeholder="${f.label}"${f.required ? " required" : ""}>`))
    .join("\n")}\n  <input type="text" name="_gotcha" style="display:none">\n  <button type="submit">${s.submitLabel || "Send"}</button>\n</form>`;
  return (
    <div className="space-y-5">
      {landing && <OfferEditor id={form.id} offer={s.offer ?? EMPTY_OFFER} onChange={(offer) => setS({ ...s, offer })} canEdit={canEdit} />}
      <Card>
        <CardHeader
          title={name || (landing ? "Untitled page" : "Untitled form")}
          description="Each question can fill a lead field (name, phone, email, address, services, notes). Anything else is added to the lead's notes."
          actions={
            <div className="flex items-center gap-2">
              <label className="flex items-center gap-2 text-small">
                <Switch checked={active} onCheckedChange={setActive} disabled={!canEdit} aria-label="Form is live" /> {active ? "Live" : "Off"}
              </label>
              <a href={urls.page} target="_blank" rel="noreferrer" className="inline-flex h-8 items-center gap-1 rounded-md border border-border px-2.5 text-small hover:bg-surface-2">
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
            <p className="text-body font-medium">Questions</p>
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
                    <span className="text-small text-muted-foreground">Saved with the lead</span>
                  ) : (
                    <Select aria-label={`Question ${i + 1} goes to`} value={f.mapTo} onChange={(e) => set(i, { mapTo: e.target.value as FormField["mapTo"] })} className="h-8 w-44" disabled={!canEdit}>
                      {MAPS.map(([v, l]) => (
                        <option key={v} value={v}>
                          → {l}
                        </option>
                      ))}
                    </Select>
                  )}
                  <label className="flex items-center gap-1.5 text-small">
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
                <p className="text-caption text-subtle-foreground">Field name: {f.id}</p>
              </div>
            ))}
            {canEdit && (
              <div className="flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={addField}>
                  <Plus /> Add question
                </Button>
                {!fields.some((f) => f.mapTo === "heardAbout") && (
                  <Button size="sm" variant="secondary" onClick={addHeard}>
                    <Plus /> Add &quot;{HEARD_QUESTION}&quot;
                  </Button>
                )}
              </div>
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
            <DesignEditor s={s} setS={setS} canEdit={canEdit} />
            <label className="flex items-center gap-2 self-end pb-2 text-body">
              <Switch checked={!!s.askConsent} onCheckedChange={(v) => setS({ ...s, askConsent: v })} disabled={!canEdit} aria-label="Ask for marketing consent" /> Ask for marketing consent (CASL)
            </label>
          </div>
          {canEdit && (
            <div className="flex flex-wrap justify-between gap-2 border-t border-border pt-3">
              <Button variant="ghost" className="text-danger" loading={pending} onClick={() => confirm(landing ? "Delete this page? It disappears from your website. Leads it created are kept." : "Delete this form? Leads it created are kept.") && start(async () => void (await deleteFormAction(form.id)))}>
                <Trash2 /> {landing ? "Delete page" : "Delete form"}
              </Button>
              <Button
                loading={pending}
                onClick={() =>
                  start(async () => {
                    const r = await saveFormAction({ id: form.id, name, fields, settings: s, active });
                    r.ok ? toast.success(landing ? "Page saved" : r.message) : toast.error(r.message);
                  })
                }
              >
                {landing ? "Save page" : "Save form"}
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
            <Select aria-label="Preview background" className="h-8 w-40 text-small" value={backdrop} onChange={(e) => setBackdrop(e.target.value as "light")}>
              <option value="light">On a light page</option>
              <option value="dark">On a dark page</option>
            </Select>
          }
        />
        <CardBody>
          <FormPreview fields={fields} settings={s} orgName={orgName} orgPhone={orgPhone} backdrop={backdrop} />
        </CardBody>
      </Card>
      <Card>
        <CardHeader title="Put it on your website" description={landing ? "Save first, then paste one of these on an empty page of your website. The page updates by itself when you change it here." : "Save first, then pick one. The form updates on your site automatically when you change it here (options 1, 2 and 4)."} />
        <CardBody className="space-y-4">
          {[
            [landing ? "1. Paste this on the page (recommended)" : "1. Paste this where the form should go (recommended)", "Works on WordPress, Wix (Embed → Custom code), Squarespace (Code block), Shopify and plain HTML. The form appears in your page and sends without leaving it.", scriptCode],
            ["2. Or use an iframe", "For site builders that only allow iframes.", iframeCode],
            ["3. Or keep your own form design", `Point your existing form at this address. Field names must match the questions' field names. Visitors are taken to your thank-you page (or ours) after sending.`, htmlCode],
          ].slice(0, landing ? 2 : 3).map(([t, d, code]) => (
            <div key={t}>
              <p className="text-body font-medium">{t}</p>
              <p className="mb-1.5 text-small text-muted-foreground">{d}</p>
              <CopyBlock text={code} label={`Copy code: ${t}`} />
            </div>
          ))}
          {!landing && <div>
            <p className="text-body font-medium">4. Or open it as a pop-up</p>
            <p className="mb-2.5 text-small text-muted-foreground">The form opens over your page, in the look you chose. Needs a site where you can paste a script.</p>
            <PopupCode id="popup" of={{ form: form.publicId }} script={urls.script} title={s.title || name} color={s.accentColor} />
          </div>}
          <p className="text-small text-muted-foreground">
            Direct link: <a className="text-primary hover:underline" href={urls.page} target="_blank" rel="noreferrer">{urls.page}</a> · Developers can also POST JSON to <code>{urls.submit}</code>.
          </p>
        </CardBody>
      </Card>
      <AdLinkCard page={urls.page} own={landing} />
      <SubmissionsCard submissions={submissions} />
    </div>
  );
}
