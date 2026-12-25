"use client";
import { useState, useTransition } from "react";
import { Copy, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { FormField, FormSettings } from "@/server/db/schema";
import { aiInstructions } from "@/lib/ad-pages";
import { deleteFormAction, saveFormAction } from "../actions";
import { AdLinkCard, CopyBlock, CopyPageButton, SubmissionsCard, type Submission } from "./parts";

type Props = {
  canEdit: boolean;
  form: { id: string; name: string; fields: FormField[]; settings: FormSettings; active: boolean };
  submitUrl: string;
  sources: { key: string; name: string }[];
  submissions: Submission[];
  orgName: string;
};

/** A landing page the owner's own AI designs. Here they say what the offer is, and copy what the AI needs to know. */
export function AiPage({ canEdit, form, submitUrl, sources, submissions, orgName }: Props) {
  const [pending, start] = useTransition();
  const [name, setName] = useState(form.name);
  const [active, setActive] = useState(form.active);
  const [s, setS] = useState<FormSettings>(form.settings);
  const set = (patch: Partial<FormSettings>) => setS({ ...s, ...patch });
  const text = aiInstructions({ submitUrl, orgName, settings: s });
  const save = () =>
    start(async () => {
      const r = await saveFormAction({ id: form.id, name, fields: form.fields, settings: s, active });
      if (r.ok) toast.success("Page saved");
      else toast.error(r.message);
    });
  return (
    <div className="space-y-5">
      <Card>
        <CardHeader
          title={name || "Untitled page"}
          description="The AI that edits your website designs the page and its questions. Whatever it asks, the answers arrive here as a lead."
          actions={
            <>
              <label className="flex items-center gap-2 text-small">
                <Switch checked={active} onCheckedChange={setActive} disabled={!canEdit} aria-label="Page is live" /> {active ? "Live" : "Off"}
              </label>
              {canEdit && <CopyPageButton id={form.id} />}
            </>
          }
        />
        <CardBody className="grid gap-4 sm:grid-cols-2">
          <Field label="Page name (only you see it)" htmlFor="ai-name">
            <Input id="ai-name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} disabled={!canEdit} />
          </Field>
          <Field label="Lead source" htmlFor="ai-source" hint="Ad clicks are credited to the ad by themselves.">
            <Select id="ai-source" value={s.sourceKey ?? "website"} onChange={(e) => set({ sourceKey: e.target.value })} disabled={!canEdit}>
              {sources.map((x) => (
                <option key={x.key} value={x.key}>
                  {x.name}
                </option>
              ))}
            </Select>
          </Field>
          <Field label="What's the offer?" htmlFor="ai-brief" className="sm:col-span-2">
            <Textarea id="ai-brief" rows={4} maxLength={3000} value={s.brief ?? ""} onChange={(e) => set({ brief: e.target.value })} placeholder="What you're selling, the price or discount, who it's for, where you work and when it ends. Add any questions you want asked." disabled={!canEdit} />
          </Field>
          <Field label="Thank-you message" htmlFor="ai-success">
            <Input id="ai-success" value={s.successMessage ?? ""} maxLength={500} onChange={(e) => set({ successMessage: e.target.value })} placeholder="Thanks! We'll be in touch shortly." disabled={!canEdit} />
          </Field>
          <Field label="Or send people to this page after (optional)" htmlFor="ai-redirect">
            <Input id="ai-redirect" type="url" value={s.redirectUrl ?? ""} onChange={(e) => set({ redirectUrl: e.target.value })} placeholder="https://yoursite.com/thank-you" disabled={!canEdit} />
          </Field>
          <label className="flex items-center gap-2 text-body sm:col-span-2">
            <Switch checked={!!s.askConsent} onCheckedChange={(v) => set({ askConsent: v })} disabled={!canEdit} aria-label="Ask for marketing consent" /> Ask for marketing consent (CASL)
          </label>
          {canEdit && (
            <div className="flex flex-wrap justify-between gap-2 border-t border-border pt-3 sm:col-span-2">
              <Button variant="ghost" className="text-danger" loading={pending} onClick={() => confirm("Delete this page? Its form stops working on your website. Leads it created are kept.") && start(async () => void (await deleteFormAction(form.id)))}>
                <Trash2 /> Delete page
              </Button>
              <Button loading={pending} onClick={save}>
                Save page
              </Button>
            </div>
          )}
        </CardBody>
      </Card>
      <Card>
        <CardHeader
          title="Give this to your AI"
          description="Paste it into the chat where you edit your website. It has your offer, and everything the AI needs to send the answers here."
          actions={
            <Button size="sm" onClick={() => navigator.clipboard.writeText(text).then(() => toast.success("Copied. Paste it into your AI."), () => toast.error("Couldn't copy. Select the text and copy it yourself."))}>
              <Copy /> Copy instructions
            </Button>
          }
        />
        <CardBody className="space-y-3">
          <CopyBlock wrap tall text={text} label="Copy the instructions" />
          <p className="text-small text-muted-foreground">If your AI is connected to Squall under Settings, Claude &amp; ChatGPT, you can also just say &quot;use the ad page instructions from Squall&quot;. Save first, so it gets your latest offer.</p>
        </CardBody>
      </Card>
      <AdLinkCard own />
      <SubmissionsCard submissions={submissions} />
    </div>
  );
}
