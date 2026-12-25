"use client";
import { useState } from "react";
import Link from "next/link";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Checkbox, Switch } from "@/components/ui/switch";
import { DAYS, DAY_LABEL, MEET_HOW, REMINDER_TIMES, type Hours, type MeetHow, type Question, type Reminder } from "@/lib/booking-slots";
import { parseMoneyToCents } from "@/lib/money";
import { useRun } from "@/lib/use-run";
import { deleteTypeAction, saveTypeAction } from "./actions";

export type TypeRow = { id: string | undefined; slug: string; name: string; description: string; minutes: number; stepMinutes: number; how: MeetHow; place: string; hostIds: string[]; /** All of them in every meeting. */ together: boolean; hours: Hours; bufferMinutes: number; noticeHours: number; horizonDays: number; dailyMax: number | null; seats: number; /** People can wait for a place in a full group. */ waitlist: boolean; questions: Question[]; reminders: Reminder[]; /** As typed. Empty means free. */ price: string; taxable: boolean; terms: string; active: boolean };
export type Charging = { currency: string; canCharge: boolean; chargesTax: boolean };

const NOTICE = [[0, "No notice"], [1, "1 hour"], [4, "4 hours"], [24, "1 day"], [48, "2 days"], [168, "1 week"]] as const;
const AHEAD = [[7, "1 week"], [14, "2 weeks"], [30, "30 days"], [60, "60 days"], [90, "90 days"]] as const;
const BREATHER = [0, 5, 10, 15, 30, 60];

export function TypeDialog({ value, owners, money, onClose }: { value: TypeRow; money: Charging; owners: { id: string; name: string; connected: boolean }[]; onClose: () => void }) {
  const { pending, run } = useRun();
  const [v, setV] = useState(value);
  const cents = v.price.trim() ? parseMoneyToCents(v.price) : 0;
  const badPrice = cents === null || cents < 0 || (cents > 0 && cents < 50);
  const set = <K extends keyof TypeRow>(k: K, x: TypeRow[K]) => setV((s) => ({ ...s, [k]: x }));
  const setDay = (d: (typeof DAYS)[number], spans: [string, string][] | undefined) => setV((s) => ({ ...s, hours: { ...s.hours, [d]: spans } }));
  const has = (r: Reminder) => v.reminders.some((x) => x.minutes === r.minutes && x.channel === r.channel);
  const flip = (r: Reminder) => set("reminders", has(r) ? v.reminders.filter((x) => !(x.minutes === r.minutes && x.channel === r.channel)) : [...v.reminders, r]);
  // Each saved value stays choosable, even one that isn't on the short list.
  const options = (list: readonly (readonly [number, string])[], cur: number, unit: string) => (list.some(([n]) => n === cur) ? list : [...list, [cur, `${cur} ${unit}`] as const]);

  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={v.id ? "Edit booking page" : "New booking page"}>
        <DialogBody className="space-y-5">
          <Field label="Name" htmlFor="ty-name" required hint="Prospects see this.">
            <Input id="ty-name" value={v.name} onChange={(e) => set("name", e.target.value)} placeholder="15-minute intro call" maxLength={80} />
          </Field>
          <Field label="What it's about" htmlFor="ty-desc">
            <Textarea id="ty-desc" rows={2} value={v.description} onChange={(e) => set("description", e.target.value)} maxLength={1000} />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Minutes" htmlFor="ty-min">
              <Input id="ty-min" type="number" min={5} max={480} step={5} value={v.minutes} onChange={(e) => set("minutes", Number(e.target.value))} />
            </Field>
            <Field label="How you meet" htmlFor="ty-how">
              <Select id="ty-how" value={v.how} onChange={(e) => set("how", e.target.value as MeetHow)}>
                {(Object.keys(MEET_HOW) as MeetHow[]).map((k) => (
                  <option key={k} value={k}>
                    {MEET_HOW[k]}
                  </option>
                ))}
              </Select>
            </Field>
          </div>
          <Field label="People per time" htmlFor="ty-seats" hint={v.seats > 1 ? "They all come to the same meeting. The page shows how many places are left, never who else is coming. Set the open hours below to when you hold it." : "More than one makes it a group, like a workshop or a demo."}>
            <Input id="ty-seats" type="number" inputMode="numeric" min={1} max={100} className="w-24" value={v.seats || ""} onChange={(e) => set("seats", Number(e.target.value))} />
          </Field>
          {v.seats > 1 && (
            <label className="flex items-start gap-2 text-[13.5px]">
              <Checkbox className="mt-0.5" checked={v.waitlist} onCheckedChange={(c) => set("waitlist", c === true)} />
              <span>
                Offer a waitlist when a time is full
                <span className="block text-[12.5px] text-muted-foreground">When a place opens, everybody waiting gets an email, and the first to take it has it.</span>
              </span>
            </label>
          )}
          {v.seats > 1 && v.how === "phone" && <p className="text-[13px] text-warning">A group meets by video or in person. Change how you meet.</p>}
          {v.how !== "phone" && (
            <Field label={v.how === "video" ? "Link to join" : "Address"} htmlFor="ty-place" required hint={v.how === "video" ? "Your Google Meet or Zoom room. They see it once they've booked." : undefined}>
              <Input id="ty-place" value={v.place} onChange={(e) => set("place", e.target.value)} placeholder={v.how === "video" ? "https://meet.google.com/abc-defg-hij" : ""} maxLength={500} />
            </Field>
          )}
          {owners.length > 1 && (
            <fieldset>
              <legend className="mb-1.5 text-[13px] font-medium">Who takes these</legend>
              <div className="flex flex-wrap gap-x-5 gap-y-2">
                {owners.map((o) => (
                  <label key={o.id} className="flex items-center gap-2 text-[13.5px]">
                    <Checkbox checked={v.hostIds.includes(o.id)} onCheckedChange={(c) => set("hostIds", c ? [...v.hostIds, o.id] : v.hostIds.filter((h) => h !== o.id))} /> {o.name}
                  </label>
                ))}
              </div>
              {v.hostIds.length > 1 && v.seats === 1 && (
                <div className="mt-3">
                  <Field label="In each meeting" htmlFor="ty-together" hint={v.together ? "Times show only when all of them are free, and everybody's time is taken." : "Each meeting goes to whoever is free and has the fewest coming up."}>
                    <Select id="ty-together" value={v.together ? "all" : "one"} onChange={(e) => set("together", e.target.value === "all")}>
                      <option value="one">One of them</option>
                      <option value="all">All of them together</option>
                    </Select>
                  </Field>
                </div>
              )}
              {v.hostIds.length > 1 && v.seats > 1 && <p className="mt-1.5 text-[12.5px] text-muted-foreground">Each person holds their own group. One fills up before the next one starts.</p>}
              {owners.some((o) => v.hostIds.includes(o.id) && !o.connected) && <p className="mt-1.5 text-[12.5px] text-muted-foreground">No outside calendar connected: {owners.filter((o) => v.hostIds.includes(o.id) && !o.connected).map((o) => o.name).join(", ")}. Each person connects their own on this page.</p>}
            </fieldset>
          )}
          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium">Open hours</legend>
            <div className="divide-y divide-border rounded-lg border border-border">
              {DAYS.map((d) => {
                const spans = v.hours[d] ?? [];
                return (
                  <div key={d} className="flex min-h-12 flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
                    <label className="flex w-28 items-center gap-2 text-[13.5px]">
                      <Checkbox checked={spans.length > 0} onCheckedChange={(c) => setDay(d, c ? [["09:00", "17:00"]] : undefined)} /> {DAY_LABEL[d]}
                    </label>
                    <div className="flex flex-1 flex-wrap items-center gap-2">
                      {spans.map(([a, b], i) => (
                        <span key={i} className="flex items-center gap-1 text-[13px]">
                          <Input aria-label={`${DAY_LABEL[d]} opens`} type="time" className="h-8 w-28 text-[13px]" value={a} onChange={(e) => setDay(d, spans.map((s, j) => (j === i ? [e.target.value, s[1]] : s)))} />
                          to
                          <Input aria-label={`${DAY_LABEL[d]} closes`} type="time" className="h-8 w-28 text-[13px]" value={b} onChange={(e) => setDay(d, spans.map((s, j) => (j === i ? [s[0], e.target.value] : s)))} />
                          {spans.length > 1 && (
                            <Button size="icon-sm" variant="ghost" aria-label="Remove these hours" onClick={() => setDay(d, spans.filter((_, j) => j !== i))}>
                              <X />
                            </Button>
                          )}
                        </span>
                      ))}
                      {spans.length > 0 && spans.length < 4 && spans.at(-1)![1] < "22:00" && (
                        <Button size="icon-sm" variant="ghost" aria-label={`Add more hours on ${DAY_LABEL[d]}`} onClick={() => { const h = Number(spans.at(-1)![1].slice(0, 2)) + 1; setDay(d, [...spans, [`${String(h).padStart(2, "0")}:00`, `${String(h + 1).padStart(2, "0")}:00`]]); }}>
                          <Plus />
                        </Button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          </fieldset>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Least notice" htmlFor="ty-notice" hint={cents && !v.noticeHours ? "At least an hour when it has a price, so there's time to pay." : undefined}>
              <Select id="ty-notice" value={v.noticeHours} onChange={(e) => set("noticeHours", Number(e.target.value))}>
                {options(NOTICE, v.noticeHours, "hours").map(([n, l]) => <option key={n} value={n}>{l}</option>)}
              </Select>
            </Field>
            <Field label="How far ahead" htmlFor="ty-ahead">
              <Select id="ty-ahead" value={v.horizonDays} onChange={(e) => set("horizonDays", Number(e.target.value))}>
                {options(AHEAD, v.horizonDays, "days").map(([n, l]) => <option key={n} value={n}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Gap between meetings" htmlFor="ty-gap">
              <Select id="ty-gap" value={v.bufferMinutes} onChange={(e) => set("bufferMinutes", Number(e.target.value))}>
                {options(BREATHER.map((n) => [n, n ? `${n} minutes` : "None"] as const), v.bufferMinutes, "minutes").map(([n, l]) => <option key={n} value={n}>{l}</option>)}
              </Select>
            </Field>
            <Field label="Most a day, each" htmlFor="ty-max">
              <Input id="ty-max" type="number" min={1} max={50} value={v.dailyMax ?? ""} placeholder="No limit" onChange={(e) => set("dailyMax", e.target.value ? Number(e.target.value) : null)} />
            </Field>
          </div>
          <fieldset className="space-y-3">
            <legend className="sr-only">Price</legend>
            <Field label={`Price (${money.currency.toUpperCase()})`} htmlFor="ty-price" error={badPrice ? ["Enter at least 0.50, or leave it empty"] : undefined} hint={cents ? "They pay by card before the time is theirs. It's held for them for half an hour." : "Leave it empty when it's free."}>
              <Input id="ty-price" inputMode="decimal" className="w-32" value={v.price} onChange={(e) => set("price", e.target.value)} placeholder="Free" maxLength={12} disabled={!money.canCharge && !v.price} />
            </Field>
            {!money.canCharge && (
              <p className="text-[13px] text-muted-foreground">
                To charge for a meeting, connect Stripe under <Link href="/settings/billing" className="text-primary underline underline-offset-2">Settings, Billing</Link>.
              </p>
            )}
            {!!cents && !badPrice && (
              <>
                {money.chargesTax && (
                  <label className="flex items-center gap-2 text-[13.5px]">
                    <Checkbox checked={v.taxable} onCheckedChange={(c) => set("taxable", c === true)} /> Charge tax on it
                  </label>
                )}
                <Field label="If they cancel" htmlFor="ty-terms" hint="Shown before they pay. Refunds never go out by themselves: you send them from the order.">
                  <Textarea id="ty-terms" rows={2} value={v.terms} onChange={(e) => set("terms", e.target.value)} placeholder="Cancel a day before and you get everything back." maxLength={1500} />
                </Field>
              </>
            )}
          </fieldset>
          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium">Reminders</legend>
            <div className="grid grid-cols-[1fr_auto_auto] items-center gap-x-6 gap-y-2 text-[13.5px]">
              <span />
              <span className="text-[12.5px] text-muted-foreground">Email</span>
              <span className="text-[12.5px] text-muted-foreground">Text</span>
              {REMINDER_TIMES.map((t) => (
                <div key={t.minutes} className="contents">
                  <span>{t.label}</span>
                  <Checkbox className="justify-self-center" aria-label={`Email ${t.label}`} checked={has({ minutes: t.minutes, channel: "email" })} onCheckedChange={() => flip({ minutes: t.minutes, channel: "email" })} />
                  <Checkbox className="justify-self-center" aria-label={`Text ${t.label}`} checked={has({ minutes: t.minutes, channel: "sms" })} onCheckedChange={() => flip({ minutes: t.minutes, channel: "sms" })} />
                </div>
              ))}
            </div>
            <p className="mt-1.5 text-[12.5px] text-muted-foreground">Texts only go to people who tick the box for them while booking.</p>
          </fieldset>
          <fieldset className="space-y-2">
            <legend className="mb-1.5 text-[13px] font-medium">Questions to ask</legend>
            {v.questions.map((q, i) => (
              <div key={q.id} className="flex items-center gap-2">
                <Input aria-label={`Question ${i + 1}`} value={q.label} onChange={(e) => set("questions", v.questions.map((x) => (x.id === q.id ? { ...x, label: e.target.value } : x)))} maxLength={200} />
                <label className="flex shrink-0 items-center gap-1.5 text-[13px]">
                  <Checkbox checked={q.required} onCheckedChange={(c) => set("questions", v.questions.map((x) => (x.id === q.id ? { ...x, required: c === true } : x)))} /> Needed
                </label>
                <Button size="icon-sm" variant="ghost" aria-label={`Remove question ${i + 1}`} onClick={() => set("questions", v.questions.filter((x) => x.id !== q.id))}>
                  <X />
                </Button>
              </div>
            ))}
            {v.questions.length < 10 && (
              <Button size="sm" variant="secondary" onClick={() => set("questions", [...v.questions, { id: Math.random().toString(36).slice(2, 10), label: "", required: false }])}>
                <Plus /> Add a question
              </Button>
            )}
          </fieldset>
          <label className="flex items-center justify-between gap-4 text-[13.5px]">
            <span>
              <span className="font-medium">People can book</span>
              <span className="block text-[12.5px] text-muted-foreground">Turn it off to close the page. Meetings already booked stay.</span>
            </span>
            <Switch checked={v.active} onCheckedChange={(c) => set("active", c)} aria-label="People can book" />
          </label>
        </DialogBody>
        <DialogFooter>
          {v.id && (
            <Button variant="danger-ghost" className="mr-auto" disabled={pending} onClick={() => confirm(`Delete "${value.name}"? Its link stops working. Meetings already booked stay.`) && run(() => deleteTypeAction(v.id!), onClose)}>
              Delete
            </Button>
          )}
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} disabled={!v.name.trim() || badPrice || (v.seats > 1 && v.how === "phone")} onClick={() => run(() => saveTypeAction({ ...v, priceCents: cents ?? 0, hours: Object.fromEntries(DAYS.filter((d) => v.hours[d]?.length).map((d) => [d, v.hours[d]!])) }), onClose)}>
            Save
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
