"use client";
import { useEffect, useMemo, useRef, useState, useTransition } from "react";
import { CalendarCheck, CheckCircle2, Eraser, XCircle } from "lucide-react";
import { EstimateDocument, type DocItem } from "@/components/crm/estimate-document";
import type { ResolvedDocStyle } from "@/lib/doc-style";
import { PrintDocButton } from "@/components/crm/print-doc-button";
import { Button } from "@/components/ui/button";
import { Input, Textarea } from "@/components/ui/input";
import { Field } from "@/components/ui/field";
import { Checkbox } from "@/components/ui/switch";
import { Alert } from "@/components/ui/misc";
import { computeTotals } from "@/lib/money";
import { fmtTz } from "@/lib/tz-input";
import { cn } from "@/lib/utils";
import { acceptAction, declineAction, slotsAction } from "./actions";

type Props = {
  token: string;
  status: string;
  tz: string;
  org: { name: string; phone: string | null; email: string | null; website: string | null; logoUrl: string | null; taxNumber: string | null; addressLine1: string | null; city: string | null; province: string | null; postalCode: string | null };
  docStyle: ResolvedDocStyle;
  estimate: { number: number; title: string | null; date: string; validUntil: string | null; message: string | null; terms: string | null; discountType: string; discountValue: number; allowSelfBooking: boolean; acceptedAt: string | null };
  recipient: { name: string; email: string | null } | null;
  address: string | null;
  items: DocItem[];
};

export function PublicEstimate(p: Props) {
  const [chosen, setChosen] = useState<Set<string>>(new Set(p.items.filter((i) => i.optional && i.selected).map((i) => i.id)));
  const [state, setState] = useState<"view" | "accepted" | "declined">(p.status === "accepted" || p.status === "converted" ? "accepted" : p.status === "declined" ? "declined" : "view");
  const [bookedAt, setBookedAt] = useState<string | null>(null);
  const items = p.items.map((i) => ({ ...i, selected: i.optional ? chosen.has(i.id) : true }));
  const totals = useMemo(() => {
    const disc = p.estimate.discountType === "amount" ? { type: "amount" as const, cents: p.estimate.discountValue } : p.estimate.discountType === "percent" ? { type: "percent" as const, bps: p.estimate.discountValue } : null;
    const t = computeTotals(items.map((i) => ({ quantity: i.quantity, unitPriceCents: i.unitPriceCents, taxRateBps: i.taxRateBps, included: !i.optional || i.selected })), disc);
    return t;
  }, [items, p.estimate.discountType, p.estimate.discountValue]);
  const open = state === "view" && ["sent", "viewed", "draft"].includes(p.status);

  return (
    <div className="mx-auto max-w-3xl space-y-5 [&>*:not(article)]:print:hidden">
      <div className="flex justify-end">
        <PrintDocButton />
      </div>
      {state === "accepted" && (
        <Alert tone="success" title="Thank you — this estimate is accepted.">
          {bookedAt ? `You're booked for ${fmtTz(bookedAt, p.tz, "EEEE, MMMM d 'at' h:mm a")}. ` : ""}
          {p.org.name} will be in touch{p.org.phone ? ` — questions? Call ${p.org.phone}` : ""}.
        </Alert>
      )}
      {state === "declined" && <Alert tone="info" title="You declined this estimate.">If you change your mind, contact {p.org.name}{p.org.phone ? ` at ${p.org.phone}` : ""}.</Alert>}
      {p.status === "expired" && state === "view" && <Alert tone="warning" title="This estimate has expired.">Please contact {p.org.name} for an updated quote.</Alert>}
      <EstimateDocument
        org={p.org}
        style={p.docStyle}
        number={p.estimate.number}
        title={p.estimate.title}
        date={p.estimate.date}
        validUntil={p.estimate.validUntil}
        recipient={p.recipient}
        address={p.address}
        items={items}
        totals={totals}
        message={p.estimate.message}
        terms={p.estimate.terms}
        renderOptional={
          open
            ? (i) => (
                <Checkbox
                  aria-label={`Add ${i.name}`}
                  checked={chosen.has(i.id)}
                  onCheckedChange={(v) =>
                    setChosen((s) => {
                      const n = new Set(s);
                      if (v) n.add(i.id);
                      else n.delete(i.id);
                      return n;
                    })
                  }
                  className="mt-1"
                />
              )
            : undefined
        }
      />
      {open && (
        <AcceptPanel
          token={p.token}
          tz={p.tz}
          allowBooking={p.estimate.allowSelfBooking}
          defaultName={p.recipient?.name ?? ""}
          defaultEmail={p.recipient?.email ?? ""}
          selected={[...chosen]}
          onAccepted={(slot) => {
            setBookedAt(slot);
            setState("accepted");
            window.scrollTo({ top: 0, behavior: "smooth" });
          }}
          onDeclined={() => setState("declined")}
        />
      )}
      <p className="pb-6 text-center text-[12px] text-subtle-foreground">
        {p.org.name}
        {p.org.website ? ` · ${p.org.website}` : ""}
      </p>
    </div>
  );
}

function AcceptPanel({ token, tz, allowBooking, defaultName, defaultEmail, selected, onAccepted, onDeclined }: { token: string; tz: string; allowBooking: boolean; defaultName: string; defaultEmail: string; selected: string[]; onAccepted: (slot: string | null) => void; onDeclined: () => void }) {
  const [name, setName] = useState(defaultName);
  const [email, setEmail] = useState(defaultEmail);
  const [agree, setAgree] = useState(false);
  const [slots, setSlots] = useState<{ date: string; slots: string[] }[] | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [slot, setSlot] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [declining, setDeclining] = useState(false);
  const [reason, setReason] = useState("");
  const [pending, start] = useTransition();
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawn = useRef(false);

  useEffect(() => {
    if (!allowBooking) return;
    let alive = true;
    slotsAction(token).then((s) => {
      if (!alive) return;
      setSlots(s);
      setDay(s.find((d) => d.slots.length)?.date ?? null);
    });
    return () => {
      alive = false;
    };
  }, [token, allowBooking]);

  // signature pad
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio;
    c.height = c.offsetHeight * ratio;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = 2.2;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#111827";
    let down = false;
    const pos = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };
    const start = (e: PointerEvent) => {
      down = true;
      c.setPointerCapture(e.pointerId);
      const [x, y] = pos(e);
      ctx.beginPath();
      ctx.moveTo(x, y);
    };
    const move = (e: PointerEvent) => {
      if (!down) return;
      const [x, y] = pos(e);
      ctx.lineTo(x, y);
      ctx.stroke();
      drawn.current = true;
    };
    const end = () => (down = false);
    c.addEventListener("pointerdown", start);
    c.addEventListener("pointermove", move);
    c.addEventListener("pointerup", end);
    c.addEventListener("pointerleave", end);
    return () => {
      c.removeEventListener("pointerdown", start);
      c.removeEventListener("pointermove", move);
      c.removeEventListener("pointerup", end);
      c.removeEventListener("pointerleave", end);
    };
  }, []);

  const clear = () => {
    const c = canvas.current!;
    c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
    drawn.current = false;
  };

  const daySlots = slots?.find((d) => d.date === day)?.slots ?? [];

  if (declining) {
    return (
      <div className="space-y-3 rounded-lg border border-border bg-surface p-5">
        <p className="font-semibold">Decline this estimate</p>
        <Field label="Anything we should know? (optional)">
          <Textarea value={reason} onChange={(e) => setReason(e.target.value)} rows={3} />
        </Field>
        {error && <Alert tone="danger">{error}</Alert>}
        <div className="flex justify-end gap-2">
          <Button variant="ghost" onClick={() => setDeclining(false)}>
            Back
          </Button>
          <Button
            variant="danger"
            loading={pending}
            onClick={() =>
              start(async () => {
                const r = await declineAction(token, reason);
                if (r.ok) onDeclined();
                else setError(r.message);
              })
            }
          >
            Decline estimate
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-5 rounded-lg border border-border bg-surface p-5 sm:p-6">
      <div>
        <h2 className="text-[17px] font-semibold">Accept this estimate</h2>
        <p className="text-[13.5px] text-muted-foreground">Choose any add-ons above, {allowBooking ? "pick a time, " : ""}then sign below.</p>
      </div>

      {allowBooking && (
        <div className="space-y-2">
          <p className="flex items-center gap-2 text-[14px] font-medium">
            <CalendarCheck className="size-4 text-primary" /> Pick a start time <span className="font-normal text-muted-foreground">(optional)</span>
          </p>
          {!slots && <p className="text-[13px] text-muted-foreground">Loading open times…</p>}
          {slots && slots.every((d) => !d.slots.length) && <p className="text-[13px] text-muted-foreground">No online times are open right now — accept and we&apos;ll call you to book.</p>}
          {slots && slots.some((d) => d.slots.length) && (
            <>
              <div className="-mx-1 flex gap-1.5 overflow-x-auto px-1 pb-1">
                {slots
                  .filter((d) => d.slots.length)
                  .map((d) => (
                    <button
                      key={d.date}
                      type="button"
                      onClick={() => {
                        setDay(d.date);
                        setSlot(null);
                      }}
                      className={cn("shrink-0 rounded-md border px-3 py-2 text-center text-[12.5px]", day === d.date ? "border-primary bg-primary-soft text-primary-soft-foreground" : "border-border hover:bg-surface-2")}
                    >
                      <span className="block font-semibold">{fmtTz(`${d.date}T12:00:00Z`, "UTC", "EEE")}</span>
                      {fmtTz(`${d.date}T12:00:00Z`, "UTC", "MMM d")}
                    </button>
                  ))}
              </div>
              <div className="grid grid-cols-3 gap-1.5 sm:grid-cols-5">
                {daySlots.map((s) => (
                  <button
                    key={s}
                    type="button"
                    onClick={() => setSlot(slot === s ? null : s)}
                    className={cn("rounded-md border py-2 text-[13px] tabular", slot === s ? "border-primary bg-primary text-primary-foreground" : "border-border hover:bg-surface-2")}
                  >
                    {fmtTz(s, tz, "h:mm a")}
                  </button>
                ))}
              </div>
            </>
          )}
        </div>
      )}

      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Your full name" required>
          <Input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" />
        </Field>
        <Field label="Email (for your copy)">
          <Input type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
        </Field>
      </div>
      <div>
        <div className="mb-1 flex items-center justify-between">
          <span className="text-[13px] font-medium">Signature</span>
          <Button type="button" variant="ghost" size="sm" onClick={clear}>
            <Eraser /> Clear
          </Button>
        </div>
        <canvas ref={canvas} className="h-36 w-full touch-none rounded-md border border-border-strong bg-white" aria-label="Draw your signature" />
      </div>
      <label className="flex items-start gap-2 text-[13.5px]">
        <Checkbox checked={agree} onCheckedChange={(v) => setAgree(v === true)} className="mt-0.5" />
        <span>I accept this estimate and agree to the terms above.</span>
      </label>
      {error && <Alert tone="danger">{error}</Alert>}
      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
        <Button variant="ghost" onClick={() => setDeclining(true)}>
          <XCircle /> Decline
        </Button>
        <Button
          size="lg"
          loading={pending}
          onClick={() => {
            if (name.trim().length < 2) return setError("Type your full name.");
            if (!drawn.current) return setError("Please sign in the box.");
            if (!agree) return setError("Please tick the box to agree to the terms.");
            setError(null);
            const image = canvas.current!.toDataURL("image/png");
            start(async () => {
              const r = await acceptAction({ token, signerName: name, signerEmail: email, signatureImage: image, agree, selectedOptionalIds: selected, slot });
              if (r.ok) onAccepted(slot);
              else {
                setError(r.message);
                if (/taken/.test(r.message)) {
                  setSlot(null);
                  slotsAction(token).then(setSlots);
                }
              }
            });
          }}
        >
          <CheckCircle2 /> {slot ? "Accept & book" : "Accept estimate"}
        </Button>
      </div>
    </div>
  );
}
