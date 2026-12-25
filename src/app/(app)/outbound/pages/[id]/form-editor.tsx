"use client";
import { useState } from "react";
import { ArrowDown, ArrowUp, MoreHorizontal, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { FIELD_KINDS, KIND_INFO, MOST_FILES, RECORD_KINDS, givesPoints, hasOptions, newField, pointsRange, sendsOn, type PageField, type PageForm } from "@/lib/landing-pages";
import { newId } from "@/lib/outbound-workflows";
import { cn } from "@/lib/utils";
import { PointsBox } from "./points-box";
import { QuizResults, startResults } from "./quiz-results";

type Named = { id: string; name: string };

/** The questions, the button, the consent line, and what happens after someone sends it in. */
export function FormEditor({ form, onChange, fields, bookings, pages, readOnly }: { form: PageForm; onChange: (f: PageForm) => void; fields: { key: string; label: string; type: string }[]; bookings: Named[]; pages: Named[]; readOnly: boolean }) {
  const [open, setOpen] = useState<string | null>(null);
  const set = (p: Partial<PageForm>) => onChange({ ...form, ...p });
  const change = (f: PageField) => set({ fields: form.fields.map((x) => (x.id === f.id ? f : x)) });
  // Questions that wait for this answer keep waiting for it under its new words.
  const rename = (f: PageField, j: number, to: string) => {
    const was = f.options[j];
    const twin = f.options.some((x, k) => k !== j && x === was);
    set({ fields: form.fields.map((x) => (x.id === f.id ? { ...x, options: x.options.map((o, k) => (k === j ? to : o)) } : was && !twin && x.showIf?.id === f.id ? { ...x, showIf: { ...x.showIf, is: x.showIf.is.map((o) => (o === was ? to : o)) } } : x)) });
  };
  const move = (i: number, by: number) => {
    const n = [...form.fields];
    [n[i], n[i + by]] = [n[i + by], n[i]];
    set({ fields: n });
  };
  const used = new Set(form.fields.map((f) => f.kind));
  const scored = form.fields.some(givesPoints);
  const [least, most] = pointsRange(form.fields);
  const stepped = form.fields.some((f, i) => i > 0 && f.step);
  return (
    <div className="space-y-5">
      <section aria-label="Questions" className="space-y-2">
        <ol className="space-y-2">
          {form.fields.map((f, i) => (
            <li key={f.id}>
              {stepped && (i === 0 || f.step) && <p className={cn("mb-1.5 text-[12.5px] font-medium text-muted-foreground", i > 0 && "mt-4")}>Step {form.fields.slice(1, i + 1).filter((x) => x.step).length + 1}</p>}
              <div className={cn("rounded-md border", open === f.id ? "border-border-strong" : "border-border")}>
              <div className="flex items-center gap-1 pr-1.5">
                <button type="button" aria-expanded={open === f.id} onClick={() => setOpen(open === f.id ? null : f.id)} className="min-w-0 flex-1 rounded-md px-3 py-2 text-left hover:bg-surface-2/60">
                  <span className="block truncate text-[13.5px] font-medium">{f.label || "No words yet"}</span>
                  <span className="block text-[12.5px] text-muted-foreground">
                    {KIND_INFO[f.kind].label}
                    {f.required ? ", required" : ""}
                    {f.showIf ? ", only for some" : ""}
                    {givesPoints(f) ? ", gives points" : ""}
                  </span>
                </button>
                {!readOnly && (
                  <Dropdown>
                    <DropdownTrigger asChild>
                      <Button variant="ghost" size="icon-sm" aria-label={`Change question ${i + 1}, ${f.label || KIND_INFO[f.kind].label}`}>
                        <MoreHorizontal />
                      </Button>
                    </DropdownTrigger>
                    <DropdownContent>
                      <DropdownItem disabled={i === 0} onSelect={() => move(i, -1)}>
                        <ArrowUp /> Move up
                      </DropdownItem>
                      <DropdownItem disabled={i === form.fields.length - 1} onSelect={() => move(i, 1)}>
                        <ArrowDown /> Move down
                      </DropdownItem>
                      <DropdownItem onSelect={() => set({ fields: form.fields.filter((x) => x.id !== f.id) })}>
                        <Trash2 /> Delete
                      </DropdownItem>
                    </DropdownContent>
                  </Dropdown>
                )}
              </div>
              {open === f.id && (
                <div className="space-y-3 border-t border-border px-3 py-3">
                  <Field label="Question" htmlFor={`q-${f.id}`}>
                    <Input id={`q-${f.id}`} value={f.label} onChange={(e) => change({ ...f, label: e.target.value })} maxLength={200} />
                  </Field>
                  {hasOptions(f.kind) && (
                    <fieldset className="space-y-1.5">
                      <legend className="mb-1.5 text-[13px] font-medium">Choices</legend>
                      {f.options.map((o, j) => (
                        <div key={j} className="flex gap-1.5">
                          <Input aria-label={`Choice ${j + 1}`} value={o} maxLength={100} onChange={(e) => rename(f, j, e.target.value)} />
                          {f.points && <PointsBox label={`Points for choice ${j + 1}`} n={f.points[j] ?? 0} onChange={(n) => change({ ...f, points: f.options.map((_, k) => (k === j ? n : f.points![k] ?? 0)) })} />}
                          <Button type="button" variant="ghost" size="icon" aria-label={`Remove choice ${j + 1}`} onClick={() => change({ ...f, options: f.options.filter((_, k) => k !== j), points: f.points?.filter((_, k) => k !== j) })}>
                            <X />
                          </Button>
                        </div>
                      ))}
                      {f.options.length < 30 && (
                        <Button type="button" size="sm" variant="ghost" className="-ml-2" onClick={() => change({ ...f, options: [...f.options, ""] })}>
                          <Plus /> Add a choice
                        </Button>
                      )}
                      <label className="flex items-center gap-2.5 pt-1 text-[13.5px]">
                        <Checkbox checked={!!f.points} onCheckedChange={(c) => change({ ...f, points: c === true ? f.options.map(() => 0) : undefined })} /> Give points for the answer
                      </label>
                      {f.points && <p className="text-[12.5px] leading-5 text-muted-foreground">Added to the prospect&apos;s score. Use a minus for a bad sign. {form.after === "result" && form.showPoints ? "Visitors see their total with their result." : "Visitors never see the points."}</p>}
                    </fieldset>
                  )}
                  {f.kind === "file" && <p className="text-[12.5px] leading-5 text-muted-foreground">Takes up to {MOST_FILES} PDFs or pictures, 4 MB each. They&apos;re kept with the prospect, for your team only.</p>}
                  {!RECORD_KINDS.includes(f.kind) && f.kind !== "checks" && f.kind !== "file" && fields.length > 0 && (
                    <Field label="Also save in" htmlFor={`qs-${f.id}`}>
                      <Select id={`qs-${f.id}`} value={f.saveTo} onChange={(e) => change({ ...f, saveTo: e.target.value })}>
                        <option value="">Only with the answers</option>
                        {fields.map((x) => (
                          <option key={x.key} value={x.key}>
                            {x.label}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  <AskedWhen f={f} before={form.fields.slice(0, i)} change={change} />
                  <label className="flex items-center gap-2.5 text-[13.5px]">
                    <Checkbox checked={f.required} onCheckedChange={(c) => change({ ...f, required: c === true })} /> They have to answer it
                  </label>
                  {i > 0 && (
                    <label className="flex items-center gap-2.5 text-[13.5px]">
                      <Checkbox checked={!!f.step} onCheckedChange={(c) => change({ ...f, step: c === true })} /> Start a new step here
                    </label>
                  )}
                </div>
              )}
              </div>
            </li>
          ))}
        </ol>
        {!readOnly && form.fields.length < 20 && (
          <Dropdown>
            <DropdownTrigger asChild>
              <Button type="button" size="sm" variant="secondary">
                <Plus /> Add a question
              </Button>
            </DropdownTrigger>
            <DropdownContent align="start">
              {FIELD_KINDS.map((k) => (
                <DropdownItem key={k} disabled={RECORD_KINDS.includes(k) && used.has(k)} onSelect={() => { const f = newField(k, newId()); set({ fields: [...form.fields, f] }); setOpen(f.id); }}>
                  {KIND_INFO[k].label}
                </DropdownItem>
              ))}
            </DropdownContent>
          </Dropdown>
        )}
      </section>
      <Field label="Button" htmlFor="fm-button">
        <Input id="fm-button" value={form.button} onChange={(e) => set({ button: e.target.value })} maxLength={40} />
      </Field>
      <Field label="Permission to message them" htmlFor="fm-consent" hint="Shown with an empty box. Ticking it lets workflows email and text them. Without it, only emails about their request, for 6 months.">
        <Textarea id="fm-consent" rows={2} value={form.consent} onChange={(e) => set({ consent: e.target.value })} maxLength={400} />
      </Field>
      <Field label="After they send it" htmlFor="fm-after">
        <Select id="fm-after" value={form.after} onChange={(e) => set({ after: e.target.value as "thanks", ...(e.target.value === "result" && !form.results?.length ? { results: startResults(most) } : {}) })}>
          <option value="thanks">Say thanks</option>
          <option value="book">Let them pick a time</option>
          <option value="page">Go to another page of yours</option>
          <option value="result">Show a result for their points</option>
          <option value="report">Show a report on their website</option>
          <option value="url">Go to a website</option>
        </Select>
      </Field>
      {form.after === "result" && <QuizResults form={form} set={set} fields={fields.filter((x) => x.type === "text")} bookings={bookings} pages={pages} readOnly={readOnly} />}
      {form.after === "report" && <p className="text-[12.5px] leading-5 text-muted-foreground">Squall opens the website they typed in and shows them what&apos;s worth fixing. The words below show only when the site can&apos;t be opened.</p>}
      {sendsOn(form) && (scored || form.minPoints != null) && (
        <Field label="Who goes there" htmlFor="fm-min" hint={form.minPoints != null ? `At least this many. The form gives between ${least} and ${most} points. Everybody else sees the thank-you below.` : undefined}>
          <div className="flex items-center gap-2">
            <Select id="fm-min" value={form.minPoints == null ? "all" : "some"} onChange={(e) => set({ minPoints: e.target.value === "all" ? null : Math.max(1, Math.ceil(most / 2)) })}>
              <option value="all">Everybody</option>
              <option value="some">With enough points</option>
            </Select>
            {form.minPoints != null && <PointsBox label="Points needed" n={form.minPoints} onChange={(minPoints) => set({ minPoints })} />}
          </div>
        </Field>
      )}
      {(form.after === "thanks" || form.after === "report" || (sendsOn(form) && form.minPoints != null)) && (
        <>
          <Field label="Thank-you title" htmlFor="fm-title">
            <Input id="fm-title" value={form.thanksTitle} onChange={(e) => set({ thanksTitle: e.target.value })} maxLength={120} />
          </Field>
          <Field label="What happens next" htmlFor="fm-body">
            <Textarea id="fm-body" rows={2} value={form.thanksBody} onChange={(e) => set({ thanksBody: e.target.value })} maxLength={1000} />
          </Field>
        </>
      )}
      {(form.after === "book" || form.after === "page") && (
        <Field label={form.after === "book" ? "Booking page" : "Next page"} htmlFor="fm-next" hint={form.after === "book" && !bookings.length ? "Make one under Meetings first." : undefined}>
          <Select id="fm-next" value={form.after === "book" ? form.bookingId : form.nextPageId} onChange={(e) => set(form.after === "book" ? { bookingId: e.target.value } : { nextPageId: e.target.value })}>
            <option value="">Choose</option>
            {(form.after === "book" ? bookings : pages).map((x) => (
              <option key={x.id} value={x.id}>
                {x.name}
              </option>
            ))}
          </Select>
        </Field>
      )}
      {form.after === "url" && (
        <Field label="Website address" htmlFor="fm-url">
          <Input id="fm-url" value={form.url} onChange={(e) => set({ url: e.target.value })} maxLength={500} placeholder="https://" />
        </Field>
      )}
    </div>
  );
}

/** Who gets asked this: everyone, or only people who gave certain answers earlier on. */
function AskedWhen({ f, before, change }: { f: PageField; before: PageField[]; change: (f: PageField) => void }) {
  const choices = before.filter((x) => hasOptions(x.kind) && x.options.some(Boolean));
  const on = choices.find((x) => x.id === f.showIf?.id);
  if (!choices.length && !f.showIf) return null;
  return (
    <div className="space-y-2">
      <Field label="Ask this" htmlFor={`qw-${f.id}`}>
        <Select id={`qw-${f.id}`} value={f.showIf ? on?.id ?? "gone" : ""} onChange={(e) => change({ ...f, showIf: e.target.value ? { id: e.target.value, is: [] } : null })}>
          <option value="">Always</option>
          {f.showIf && !on && <option value="gone">After a question that comes later or is gone</option>}
          {choices.map((x) => (
            <option key={x.id} value={x.id}>
              Only for some answers to: {x.label || "No words yet"}
            </option>
          ))}
        </Select>
      </Field>
      {on && (
        <fieldset className="space-y-1.5 pl-0.5">
          <legend className="mb-1.5 text-[13px] text-muted-foreground">When they picked</legend>
          {on.options.filter(Boolean).map((o) => (
            <label key={o} className="flex items-center gap-2.5 text-[13.5px]">
              <Checkbox checked={f.showIf!.is.includes(o)} onCheckedChange={(c) => change({ ...f, showIf: { id: on.id, is: c === true ? [...f.showIf!.is, o] : f.showIf!.is.filter((x) => x !== o) } })} /> {o}
            </label>
          ))}
        </fieldset>
      )}
    </div>
  );
}
