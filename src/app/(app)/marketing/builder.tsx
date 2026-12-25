"use client";
import { useEffect, useState, useTransition } from "react";
import { toast } from "sonner";
import { Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { renderTemplate } from "@/lib/automation-recipes";
import type { Segment } from "@/server/db/schema";
import { previewAction, saveCampaignAction } from "./actions";
import { cn } from "@/lib/utils";

type Initial = { id?: string; name: string; channel: "sms" | "email"; segment: Segment; smsBody: string; emailSubject: string; emailBody: string };
type Preview = Awaited<ReturnType<typeof previewAction>>;

const BLANK: Initial = {
  name: "",
  channel: "sms",
  segment: {},
  smsBody: "Hi {first_name}, spring is here! {company} is booking window and gutter cleaning now. Reply to this text to grab a spot.",
  emailSubject: "Spring cleaning with {company}",
  emailBody: "Hi {first_name},\n\nSpring is here and we're booking window and gutter cleaning now. Reply to this email or call us to grab a spot.\n\nThanks,\n{company}",
};

export function CampaignBuilder({ tags, company, initial = BLANK }: { tags: string[]; company: string; initial?: Initial }) {
  const [v, setV] = useState<Initial>(initial);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [loading, startPreview] = useTransition();
  const [saving, startSave] = useTransition();
  const seg = v.segment;
  const setSeg = (s: Partial<Segment>) => setV((x) => ({ ...x, segment: { ...x.segment, ...s } }));
  const segKey = JSON.stringify([v.channel, seg]);
  useEffect(() => {
    const t = setTimeout(() => startPreview(async () => setPreview(await previewAction(v.channel, JSON.parse(segKey)[1]))), 300);
    return () => clearTimeout(t);
  }, [segKey, v.channel]);
  const sample = { first_name: "Jane", company };
  const smsLen = renderTemplate(v.smsBody, sample).length + " Reply STOP to opt out.".length;
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <Card>
          <CardHeader title="Campaign" />
          <CardBody className="grid gap-3 sm:grid-cols-2">
            <Field label="Name" htmlFor="c-name">
              <Input id="c-name" value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} placeholder="Spring 2027 windows" />
            </Field>
            <Field label="Send by" htmlFor="c-channel">
              <Select id="c-channel" value={v.channel} onChange={(e) => setV({ ...v, channel: e.target.value as "sms" | "email" })}>
                <option value="sms">Text message</option>
                <option value="email">Email</option>
              </Select>
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Audience" description="Filters combine. Leave them empty to include every customer who can legally receive it." />
          <CardBody className="grid gap-3 sm:grid-cols-2">
            {tags.length > 0 && (
              <fieldset className="sm:col-span-2">
                <legend className="text-small font-medium">Has any of these tags</legend>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  {tags.map((t) => {
                    const on = (seg.tags ?? []).includes(t);
                    return (
                      <button
                        key={t}
                        type="button"
                        aria-pressed={on}
                        onClick={() => setSeg({ tags: on ? (seg.tags ?? []).filter((x) => x !== t) : [...(seg.tags ?? []), t] })}
                        className={cn("rounded-full border px-3 py-1 text-small transition-colors", on ? "border-primary bg-primary-soft font-medium text-primary" : "border-border text-muted-foreground hover:bg-surface-2 hover:text-foreground")}
                      >
                        {t}
                      </button>
                    );
                  })}
                </div>
              </fieldset>
            )}
            <Field label="Town" htmlFor="c-city">
              <Input id="c-city" value={seg.city ?? ""} onChange={(e) => setSeg({ city: e.target.value || null })} placeholder="Any" />
            </Field>
            <Field label="Last service" htmlFor="c-last">
              <Select
                id="c-last"
                value={seg.lastServiceOlderThanDays ? `older:${seg.lastServiceOlderThanDays}` : seg.lastServiceWithinDays ? `within:${seg.lastServiceWithinDays}` : ""}
                onChange={(e) => {
                  const [k, n] = e.target.value.split(":");
                  setSeg({ lastServiceOlderThanDays: k === "older" ? Number(n) : null, lastServiceWithinDays: k === "within" ? Number(n) : null });
                }}
              >
                <option value="">Any time</option>
                <option value="within:365">In the last year</option>
                <option value="older:180">More than 6 months ago</option>
                <option value="older:365">More than a year ago (win-back)</option>
              </Select>
            </Field>
            <Field label="Service plan" htmlFor="c-plan">
              <Select id="c-plan" value={seg.hasActivePlan ?? ""} onChange={(e) => setSeg({ hasActivePlan: (e.target.value || null) as Segment["hasActivePlan"] })}>
                <option value="">Either</option>
                <option value="no">No active plan (upsell)</option>
                <option value="yes">Has an active plan</option>
              </Select>
            </Field>
          </CardBody>
        </Card>
        <Card>
          <CardHeader title="Message" description="Fields: {first_name} {company}" />
          <CardBody className="space-y-3">
            {v.channel === "sms" ? (
              <Field label="Text" htmlFor="c-sms" hint={`${smsLen} characters with the opt-out line · ${Math.ceil(smsLen / 153)} SMS each. "Reply STOP to opt out." is added automatically.`}>
                <Textarea id="c-sms" rows={4} value={v.smsBody} onChange={(e) => setV({ ...v, smsBody: e.target.value })} />
              </Field>
            ) : (
              <>
                <Field label="Subject" htmlFor="c-subject">
                  <Input id="c-subject" value={v.emailSubject} onChange={(e) => setV({ ...v, emailSubject: e.target.value })} />
                </Field>
                <Field label="Email" htmlFor="c-email" hint="Your business name, address and an unsubscribe link are added to the bottom.">
                  <Textarea id="c-email" rows={8} value={v.emailBody} onChange={(e) => setV({ ...v, emailBody: e.target.value })} />
                </Field>
              </>
            )}
            <div className="rounded-lg bg-surface-2 p-3 text-body">
              <p className="mb-1 text-caption font-medium text-muted-foreground">Preview</p>
              <p className="whitespace-pre-wrap">{v.channel === "sms" ? `${renderTemplate(v.smsBody, sample)} Reply STOP to opt out.` : renderTemplate(v.emailBody, sample)}</p>
            </div>
          </CardBody>
        </Card>
        <div className="flex justify-end">
          <Button
            loading={saving}
            onClick={() =>
              startSave(async () => {
                const r = await saveCampaignAction({ ...v, segment: seg });
                if (r?.ok === false) toast.error(r.message);
                else if (v.id) toast.success("Draft saved");
              })
            }
          >
            Save draft
          </Button>
        </div>
      </div>
      <Card className="h-fit lg:sticky lg:top-4">
        <CardHeader title="Who gets it" />
        <CardBody className="space-y-2 text-body" aria-live="polite">
          {!preview ? (
            <p className="text-muted-foreground">Counting…</p>
          ) : (
            <>
              <p className="flex items-center gap-2 text-2xl font-semibold tabular">
                <Users className="size-5 text-muted-foreground" /> {preview.count}
                {loading && <span className="text-caption font-normal text-muted-foreground">updating</span>}
              </p>
              <p className="text-muted-foreground">
                {preview.express} opted in · {preview.implied} customers from the last 2 years
              </p>
              <ul className="space-y-0.5 border-t border-border pt-2 text-small text-muted-foreground">
                <li>Left out, no {v.channel === "sms" ? "mobile number" : "email"}: {preview.excluded.noAddress}</li>
                <li>Left out, unsubscribed: {preview.excluded.optedOut}</li>
                <li>Left out, no consent (no opt-in and no purchase in 2 years): {preview.excluded.noConsent}</li>
              </ul>
              {preview.sample.length > 0 && (
                <div className="flex flex-wrap gap-1 pt-1">
                  {preview.sample.map((n) => (
                    <Badge key={n}>{n}</Badge>
                  ))}
                  {preview.count > preview.sample.length && <span className="text-caption text-muted-foreground">+{preview.count - preview.sample.length} more</span>}
                </div>
              )}
            </>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
