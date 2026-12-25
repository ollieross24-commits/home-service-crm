"use client";
import { useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { MOST_RESULTS, givesPoints, newResult, pointsRange, resultRange, type PageForm, type QuizResult } from "@/lib/landing-pages";
import { newId } from "@/lib/outbound-workflows";
import { cn } from "@/lib/utils";
import { PointsBox } from "./points-box";

type Named = { id: string; name: string };

/** Two to start with, split halfway. */
export const startResults = (most: number): QuizResult[] => [newResult(newId()), newResult(newId(), { from: Math.max(1, Math.ceil(most / 2)) })];

/** What a quiz can end with: who gets it, what it says, and what its button opens. */
export function QuizResults({ form, set, fields, bookings, pages, readOnly }: { form: PageForm; set: (p: Partial<PageForm>) => void; fields: { key: string; label: string }[]; bookings: Named[]; pages: Named[]; readOnly: boolean }) {
  const results = form.results ?? [];
  const [open, setOpen] = useState<string | null>(null);
  const [least, most] = pointsRange(form.fields);
  const scored = form.fields.some(givesPoints);
  const change = (r: QuizResult) => set({ results: results.map((x) => (x.id === r.id ? r : x)) });
  const add = () => {
    const r = newResult(newId(), { from: (results.at(-1)?.from ?? 0) + 10 });
    set({ results: [...results, r] });
    setOpen(r.id);
  };
  return (
    <section aria-label="Results" className="space-y-3">
      <p className="text-[12.5px] leading-5 text-muted-foreground">
        {scored ? `Answers on this form add up to between ${least} and ${most} points.` : "No answer gives points yet. Open a question where people pick something and tick “Give points for the answer”."}
      </p>
      <ol className="space-y-2">
        {results.map((r, i) => {
          const isOpen = open === r.id;
          const at = `rs-${r.id}`;
          return (
            <li key={r.id} className={cn("rounded-md border", isOpen ? "border-border-strong" : "border-border")}>
              <button type="button" aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : r.id)} className="block w-full rounded-md px-3 py-2 text-left hover:bg-surface-2/60">
                <span className="block truncate text-[13.5px] font-medium">{r.title || "No title yet"}</span>
                <span className="block text-[12.5px] tabular-nums text-muted-foreground">{resultRange(results, i)}</span>
              </button>
              {isOpen && (
                <div className="space-y-3 border-t border-border px-3 py-3">
                  {i > 0 && (
                    <Field label="Starts at" htmlFor={`${at}-from`}>
                      <div className="flex items-center gap-2 text-[13.5px]">
                        <PointsBox id={`${at}-from`} label="Points it starts at" n={r.from} onChange={(from) => change({ ...r, from })} /> points
                      </div>
                    </Field>
                  )}
                  <Field label="Title" htmlFor={`${at}-title`}>
                    <Input id={`${at}-title`} value={r.title} maxLength={120} onChange={(e) => change({ ...r, title: e.target.value })} placeholder={i ? "You're ahead of most" : "There's work to do"} />
                  </Field>
                  <Field label="What you tell them" htmlFor={`${at}-body`}>
                    <Textarea id={`${at}-body`} rows={4} value={r.body} maxLength={2000} onChange={(e) => change({ ...r, body: e.target.value })} />
                  </Field>
                  <Field label="Button under it" htmlFor={`${at}-to`} hint={r.to === "book" && !bookings.length ? "Make a booking page under Meetings first." : undefined}>
                    <Select id={`${at}-to`} value={r.to} onChange={(e) => change({ ...r, to: e.target.value as "book", toId: "", button: r.button || (e.target.value === "book" ? "Pick a time" : "") })}>
                      <option value="">No button</option>
                      <option value="book">Lets them pick a time</option>
                      <option value="page">Opens a page of yours</option>
                      <option value="url">Opens a website</option>
                    </Select>
                  </Field>
                  {(r.to === "book" || r.to === "page") && (
                    <Field label={r.to === "book" ? "Which booking page" : "Which page"} htmlFor={`${at}-id`}>
                      <Select id={`${at}-id`} value={r.toId} onChange={(e) => change({ ...r, toId: e.target.value })}>
                        <option value="">Choose</option>
                        {(r.to === "book" ? bookings : pages).map((x) => (
                          <option key={x.id} value={x.id}>
                            {x.name}
                          </option>
                        ))}
                      </Select>
                    </Field>
                  )}
                  {r.to === "url" && (
                    <Field label="Its address" htmlFor={`${at}-url`}>
                      <Input id={`${at}-url`} value={r.url} maxLength={500} placeholder="https://" onChange={(e) => change({ ...r, url: e.target.value })} />
                    </Field>
                  )}
                  {r.to && (
                    <Field label="What the button says" htmlFor={`${at}-button`}>
                      <Input id={`${at}-button`} value={r.button} maxLength={40} onChange={(e) => change({ ...r, button: e.target.value })} />
                    </Field>
                  )}
                  <Field label="Tag them" htmlFor={`${at}-tag`} hint="A workflow can start from it. If they do the quiz again and get another result, this tag is swapped for the new one.">
                    <Input id={`${at}-tag`} list="pg-tags" value={r.tag} maxLength={40} placeholder="No tag" onChange={(e) => change({ ...r, tag: e.target.value })} />
                  </Field>
                  {!readOnly && results.length > 2 && (
                    <Button type="button" size="sm" variant="ghost" className="-ml-2" onClick={() => set({ results: results.filter((x) => x.id !== r.id) })}>
                      <Trash2 /> Delete this result
                    </Button>
                  )}
                </div>
              )}
            </li>
          );
        })}
      </ol>
      {!readOnly && results.length < MOST_RESULTS && (
        <Button type="button" size="sm" variant="secondary" onClick={add}>
          <Plus /> Add a result
        </Button>
      )}
      <label className="flex items-center gap-2.5 pt-1 text-[13.5px]">
        <Checkbox checked={!!form.showPoints} onCheckedChange={(c) => set({ showPoints: c === true })} /> Show them how many points they got
      </label>
      {fields.length > 0 && (
        <Field label="Also save the result in" htmlFor="fm-result-to" hint="Then your messages can say which result they got.">
          <Select id="fm-result-to" value={form.resultTo ?? ""} onChange={(e) => set({ resultTo: e.target.value })}>
            <option value="">Only with the answers</option>
            {fields.map((x) => (
              <option key={x.key} value={x.key}>
                {x.label}
              </option>
            ))}
          </Select>
        </Field>
      )}
    </section>
  );
}
