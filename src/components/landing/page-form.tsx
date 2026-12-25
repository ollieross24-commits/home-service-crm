"use client";
import { useEffect, useRef, useState, useSyncExternalStore, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { EmailInput } from "@/components/email-input";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/switch";
import { cn } from "@/lib/utils";
import { SEND_LIMIT } from "@/lib/file-requests";
import { answerProblem, askedFields, stepsOf, type Answers, type PageField, type ShownResult } from "@/lib/landing-pages";
import { BLOG, sourceOf } from "@/lib/page-numbers";
import { fitToSend } from "@/lib/shrink-photo";
import { startedFormAction, submitPageAction } from "@/app/l/actions";
import { adClick } from "@/lib/ad-clicks";
import { trackLead } from "@/app/f/[publicId]/meta-pixel";
import { FileQuestion } from "./file-question";
import { QuizResultView } from "./quiz-result";

const AUTO: Partial<Record<PageField["kind"], { type?: string; auto?: string }>> = { name: { auto: "name" }, company: { auto: "organization" }, email: { type: "email", auto: "email" }, phone: { type: "tel", auto: "tel" }, website: { type: "text", auto: "url" }, city: { auto: "address-level2" } };
const never = () => () => {};

/** The form visitors fill in. In the editor it shows the same thing but sends nothing. */
export function PageFormView({ slug, name, form, orgName, uid, preview, from, face, shown }: { slug: string; name: string; form: { fields: PageField[]; button: string; consent: string }; orgName: string; uid: string; preview?: boolean; /** Where they came from, when the address doesn't say. */ from?: { source: string; campaign: string }; /** The headline face, for the result of a quiz. */ face?: string; /** In the editor: the result to look at instead of the questions. */ shown?: ShownResult | null }) {
  const [pending, start] = useTransition();
  const [values, setValues] = useState<Record<string, string | string[]>>({});
  const [agreed, setAgreed] = useState(false);
  /** The files themselves. `values` only has their names until they're sent. */
  const [picked, setPicked] = useState<Record<string, File[]>>({});
  const [sending, setSending] = useState<{ n: number; of: number } | null>(null);
  /** What already arrived, so a second try doesn't send it twice. */
  const arrived = useRef(new WeakMap<File, string>());
  const [errs, setErrs] = useState<Record<string, string[] | undefined>>({});
  const [msg, setMsg] = useState<string | null>(null);
  const [thanks, setThanks] = useState<{ title: string; body: string } | null>(null);
  const [result, setResult] = useState<ShownResult | null>(null);
  // Buttons do nothing until the page is running, so a fast tap can't reload it and lose the answers.
  const ready = useSyncExternalStore(never, () => true, () => false);

  // Steps nobody would see anything in are left out, so the count is right for this person.
  const asked = askedFields(form.fields, values);
  const steps = stepsOf(form.fields).map((s) => s.filter((f) => asked.includes(f))).filter((s) => s.length);
  const [at, setAt] = useState(0);
  const step = Math.min(at, Math.max(0, steps.length - 1));
  const last = step >= steps.length - 1;
  const top = useRef<HTMLDivElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current) return;
    moved.current = false;
    top.current?.focus({ preventScroll: true });
    const y = top.current?.getBoundingClientRect().top ?? 0;
    if (y < 0) top.current?.scrollIntoView({ block: "start" });
  }, [step]);
  const via = () => (from ? BLOG : sourceOf(new URLSearchParams(window.location.search), document.referrer, window.location.host));
  /** Counted once, and only that it happened. A form under a blog post has no visits of its own to compare with. */
  const begun = useRef(false);
  const begin = () => {
    if (begun.current || preview || from) return;
    begun.current = true;
    void startedFormAction(slug, via()).catch(() => {});
  };
  const go = (to: number) => {
    moved.current = true;
    setErrs({});
    setMsg(null);
    setAt(to);
  };

  if (shown || result) return <QuizResultView result={(shown || result)!} face={face} preview={preview} />;
  if (thanks)
    return (
      <div role="status" className="space-y-1.5">
        <p className="text-[22px] font-semibold leading-snug">{thanks.title}</p>
        {thanks.body && <p className="whitespace-pre-wrap text-[15.5px] leading-relaxed text-muted-foreground">{thanks.body}</p>}
      </div>
    );

  /** Puts problems on the questions they're about, and shows the step those are on. */
  const complain = (fieldErrors: Record<string, string[] | undefined>, message: string) => {
    setErrs(fieldErrors);
    const where = steps.findIndex((s) => s.some((f) => fieldErrors[f.id]));
    if (where >= 0) setAt(where);
    setMsg(message);
  };

  /** Sends the files ahead, one at a time. Null when one didn't make it. */
  const sendFiles = async (): Promise<Answers | null> => {
    const answers: Answers = { ...values };
    const wanted = asked.filter((f) => f.kind === "file");
    for (const f of form.fields) if (f.kind === "file") delete answers[f.id];
    const all = wanted.flatMap((f) => (picked[f.id] ?? []).map((file) => ({ f, file })));
    for (const [i, { f, file }] of all.entries()) {
      if (!arrived.current.has(file)) {
        setSending({ n: i + 1, of: all.length });
        const fits = await fitToSend(file, SEND_LIMIT);
        const body = new FormData();
        body.append("file", fits);
        const r = fits.size > SEND_LIMIT ? null : await fetch(`/api/form-file/${encodeURIComponent(slug)}`, { method: "POST", body }).catch(() => undefined);
        const said = r ? ((await r.json().catch(() => null)) as { token?: string; error?: string } | null) : null;
        if (!r?.ok || !said?.token) {
          const why = r === null || r?.status === 413 ? "It's over 4 MB." : r === undefined ? "There's no connection. Try again in a moment." : (said?.error ?? "Try again.");
          complain({ [f.id]: [`${file.name} didn't go. ${why}`] }, "One of your files didn't go, so nothing was sent yet.");
          return null;
        }
        arrived.current.set(file, said.token);
      }
      answers[f.id] = [...[answers[f.id] ?? []].flat(), arrived.current.get(file)!];
    }
    return answers;
  };

  const submit = async (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (pending || sending) return;
    if (preview) return last ? undefined : go(step + 1);
    const bad = Object.fromEntries((steps[step] ?? []).flatMap((f) => { const p = answerProblem(f, values[f.id]); return p ? [[f.id, [p]]] : []; }));
    setErrs(bad);
    setMsg(null);
    const first = Object.keys(bad)[0];
    if (first) return document.getElementById(`${uid}-${first}`)?.focus();
    if (!last) return go(step + 1);
    const site = String(new FormData(e.currentTarget).get("site_url") ?? "");
    const q = new URLSearchParams(window.location.search);
    const utm = (k: string) => q.get(`utm_${k}`) ?? undefined;
    const answers = await sendFiles();
    setSending(null);
    if (!answers) return;
    start(async () => {
      const r = await submitPageAction(slug, { answers: answers as Record<string, string | string[]>, agreed, timezone: Intl.DateTimeFormat().resolvedOptions().timeZone, from: utm("source") || !from ? { source: utm("source"), medium: utm("medium"), campaign: utm("campaign") } : from, via: via(), click: adClick(), site });
      if (!r.ok) {
        // A file that waited too long is gone there. It's still here, so the next try sends it again.
        for (const f of form.fields) if (f.kind === "file" && r.fieldErrors?.[f.id]) for (const x of picked[f.id] ?? []) arrived.current.delete(x);
        return complain(r.fieldErrors ?? {}, r.message ?? "That didn't go through. Try again.");
      }
      trackLead(name);
      // Opened over another website: the script there needs to know not to offer it again. It says nothing about who.
      if (window.parent !== window) window.parent.postMessage({ squallForm: "sent" }, "*");
      const d = r.data as { go?: string; thanks?: { title: string; body: string }; result?: ShownResult };
      if (d.go) window.location.assign(d.go);
      else if (d.result) setResult(d.result);
      else if (d.thanks) setThanks(d.thanks);
    });
  };

  return (
    <form onSubmit={submit} onChange={begin} noValidate className="space-y-4 [&_input]:h-11 [&_input]:text-[16px] [&_label]:text-[14.5px] [&_select]:h-11 [&_select]:text-[16px] [&_textarea]:text-[16px]">
      {steps.length > 1 && (
        <div ref={top} tabIndex={-1} className="scroll-mt-6 outline-none">
          <p className="text-[14px] text-muted-foreground" aria-live="polite">
            Step {step + 1} of {steps.length}
          </p>
          <div aria-hidden className="mt-2 flex gap-1.5">
            {steps.map((_, i) => (
              <span key={i} className={cn("h-1 flex-1 rounded-full", i <= step ? "bg-[var(--page-ink)]" : "bg-border")} />
            ))}
          </div>
        </div>
      )}
      {msg && <Alert tone="danger">{msg}</Alert>}
      {(steps[step] ?? []).map((f) => {
        const id = `${uid}-${f.id}`;
        const set = (v: string | string[]) => setValues((x) => ({ ...x, [f.id]: v }));
        const v = values[f.id] ?? "";
        if (f.kind === "file")
          return <FileQuestion key={f.id} id={id} f={f} picked={picked[f.id] ?? []} error={errs[f.id]?.[0]} busy={pending || !!sending} onChange={(files) => { setPicked((x) => ({ ...x, [f.id]: files })); set(files.map((x) => x.name)); setErrs((x) => ({ ...x, [f.id]: undefined })); }} />;
        if (f.kind === "checks" || (f.kind === "choice" && f.options.length <= 4)) {
          const many = f.kind === "checks";
          const on = many ? (Array.isArray(v) ? v : []) : [];
          return (
            <fieldset key={f.id} id={id} tabIndex={-1} aria-describedby={errs[f.id] ? `${id}-err` : undefined}>
              <legend className="mb-1.5 text-[14.5px] font-medium">
                {f.label}
                {f.required && <span className="text-danger"> *</span>}
              </legend>
              <div className="space-y-2">
                {f.options.filter(Boolean).map((o) => (
                  <label key={o} className="flex min-h-7 items-center gap-2.5 text-[15.5px]">
                    <input type={many ? "checkbox" : "radio"} name={id} className="!size-4 !h-4 accent-[var(--primary)]" checked={many ? on.includes(o) : v === o} onChange={(e) => set(many ? (e.target.checked ? [...on, o] : on.filter((x) => x !== o)) : o)} />
                    {o}
                  </label>
                ))}
              </div>
              {errs[f.id] && (
                <p id={`${id}-err`} className="mt-1 text-[13px] text-danger">
                  {errs[f.id]![0]}
                </p>
              )}
            </fieldset>
          );
        }
        return (
          <Field key={f.id} label={f.label} htmlFor={id} required={f.required} error={errs[f.id]}>
            {f.kind === "long" ? (
              <Textarea id={id} rows={4} maxLength={4000} value={String(v)} onChange={(e) => set(e.target.value)} />
            ) : f.kind === "choice" ? (
              <Select id={id} value={String(v)} onChange={(e) => set(e.target.value)}>
                <option value="">Choose</option>
                {f.options.filter(Boolean).map((o) => (
                  <option key={o}>{o}</option>
                ))}
              </Select>
            ) : f.kind === "email" ? (
              <EmailInput id={id} autoComplete="email" maxLength={300} value={String(v)} onChange={(e) => set(e.target.value)} />
            ) : (
              <Input id={id} type={AUTO[f.kind]?.type ?? "text"} autoComplete={AUTO[f.kind]?.auto} maxLength={300} value={String(v)} onChange={(e) => set(e.target.value)} />
            )}
          </Field>
        );
      })}
      <div className="hidden" aria-hidden>
        <label>
          Leave this empty <input name="site_url" tabIndex={-1} autoComplete="off" />
        </label>
      </div>
      {last && form.consent && (
        <label className="flex items-start gap-2.5 text-[14px] leading-snug">
          <Checkbox checked={agreed} onCheckedChange={(c) => setAgreed(c === true)} className="mt-0.5" /> {form.consent}
        </label>
      )}
      <div className="flex gap-2.5">
        {step > 0 && (
          <Button type="button" size="lg" variant="secondary" disabled={pending || !!sending} className="h-12 px-5 text-[16px]" onClick={() => go(step - 1)}>
            Back
          </Button>
        )}
        {/* The second tap of a double tap would press the next step's button, which sits in the same place. */}
        <Button type="submit" size="lg" loading={pending || !!sending} disabled={!ready} className="h-12 min-w-0 flex-1 text-[16px]" onClick={(e) => e.detail > 1 && e.preventDefault()}>
          {sending ? (sending.of > 1 ? `Sending file ${sending.n} of ${sending.of}` : "Sending your file") : last ? form.button || "Send" : "Next"}
        </Button>
      </div>
      {last && <p className="text-[13px] leading-snug text-muted-foreground">{orgName} gets these details and may reply about your request.</p>}
    </form>
  );
}
