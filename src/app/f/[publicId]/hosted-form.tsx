"use client";
import { useEffect, useRef, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import type { FormField, FormSettings } from "@/server/db/schema";

type F = { publicId: string; name: string; fields: FormField[]; settings: FormSettings; orgName: string; orgPhone: string | null };

export function HostedForm({ form, embed, page, sent, error }: { form: F; embed: boolean; page: string | null; sent: boolean; error: string | null }) {
  const root = useRef<HTMLDivElement>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<string | null>(error);
  const [done, setDone] = useState<string | null>(sent ? form.settings.successMessage || "Thanks! We got your request." : null);
  const [busy, setBusy] = useState(false);
  const s = form.settings;
  // Tell the embedding page how tall we are.
  useEffect(() => {
    if (!embed || !root.current) return;
    const post = () => window.parent.postMessage({ type: "crm-form-height", form: form.publicId, height: root.current!.scrollHeight }, "*");
    const ro = new ResizeObserver(post);
    ro.observe(root.current);
    post();
    return () => ro.disconnect();
  }, [embed, form.publicId]);

  async function submit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setMessage(null);
    const fd = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {};
    for (const k of new Set(fd.keys())) {
      const all = fd.getAll(k).map(String);
      body[k] = form.fields.find((f) => f.id === k)?.type === "checkboxes" ? all : all[0];
    }
    body._page = page ?? location.href;
    try {
      const res = await fetch(`/api/forms/${form.publicId}`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json" }, body: JSON.stringify(body) });
      const j = (await res.json()) as { ok: boolean; message: string; fieldErrors?: Record<string, string[]>; redirectUrl?: string | null };
      if (j.ok) {
        if (j.redirectUrl) {
          if (embed) window.parent.postMessage({ type: "crm-form-redirect", form: form.publicId, url: j.redirectUrl }, "*");
          else window.location.href = j.redirectUrl;
        }
        setDone(j.message);
      } else {
        setErrors(j.fieldErrors ?? {});
        setMessage(j.message);
      }
    } catch {
      setMessage("Couldn't send. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const accent = s.accentColor ? { background: s.accentColor, borderColor: s.accentColor } : undefined;
  return (
    <div ref={root} className={embed ? "" : "mx-auto max-w-xl"}>
      {!embed && (
        <header className="mb-4 text-center">
          <h1 className="text-2xl font-semibold">{s.title || form.orgName}</h1>
          {s.intro && <p className="mt-1 text-muted-foreground">{s.intro}</p>}
        </header>
      )}
      <Card>
        <CardBody>
          {done ? (
            <div className="py-8 text-center" role="status">
              <CheckCircle2 className="mx-auto size-10 text-success" />
              <p className="mt-3 text-lg font-semibold">{done}</p>
            </div>
          ) : (
            <form onSubmit={submit} className="space-y-3" noValidate>
              {embed && s.title && <h2 className="text-lg font-semibold">{s.title}</h2>}
              {embed && s.intro && <p className="text-[13.5px] text-muted-foreground">{s.intro}</p>}
              {message && <Alert tone="danger">{message}</Alert>}
              <div aria-hidden className="absolute -left-[9999px] h-0 overflow-hidden">
                <input type="text" name="_gotcha" tabIndex={-1} autoComplete="off" />
              </div>
              {form.fields.map((f) => {
                const err = errors[f.id]?.[0];
                const id = `q-${f.id}`;
                const label = (
                  <>
                    {f.label}
                    {f.required && <span className="text-danger"> *</span>}
                  </>
                );
                if (f.type === "checkboxes")
                  return (
                    <fieldset key={f.id}>
                      <legend className="mb-1.5 text-[13.5px] font-medium">{label}</legend>
                      <div className="grid gap-1.5 sm:grid-cols-2">
                        {(f.options ?? []).map((o) => (
                          <label key={o} className="flex items-center gap-2 text-[14px]">
                            <input type="checkbox" name={f.id} value={o} className="size-4 accent-[var(--primary)]" /> {o}
                          </label>
                        ))}
                      </div>
                      {err && <p className="mt-1 text-[12.5px] text-danger">{err}</p>}
                    </fieldset>
                  );
                return (
                  <Field key={f.id} label={label} htmlFor={id} error={err}>
                    {f.type === "textarea" ? (
                      <Textarea id={id} name={f.id} rows={3} placeholder={f.placeholder} aria-invalid={!!err} />
                    ) : f.type === "select" ? (
                      <Select id={id} name={f.id} aria-invalid={!!err} defaultValue="">
                        <option value="">Choose…</option>
                        {(f.options ?? []).map((o) => (
                          <option key={o}>{o}</option>
                        ))}
                      </Select>
                    ) : (
                      <Input
                        id={id}
                        name={f.id}
                        placeholder={f.placeholder}
                        aria-invalid={!!err}
                        type={f.type === "email" ? "email" : f.type === "phone" ? "tel" : f.type === "number" ? "number" : f.type === "date" ? "date" : "text"}
                        autoComplete={f.mapTo === "fullName" ? "name" : f.mapTo === "email" ? "email" : f.mapTo === "phone" ? "tel" : f.mapTo === "address" ? "street-address" : f.mapTo === "city" ? "address-level2" : f.mapTo === "postalCode" ? "postal-code" : undefined}
                        inputMode={f.type === "phone" ? "tel" : undefined}
                      />
                    )}
                  </Field>
                );
              })}
              {s.askConsent && (
                <label className="flex items-start gap-2 text-[13px] text-muted-foreground">
                  <input type="checkbox" name="_consent" value="yes" className="mt-0.5 size-4 accent-[var(--primary)]" />
                  <span>Yes, {form.orgName} may send me occasional offers and reminders by email or text. I can unsubscribe at any time.</span>
                </label>
              )}
              <Button type="submit" size="lg" className="w-full" loading={busy} style={accent}>
                {s.submitLabel || "Send"}
              </Button>
            </form>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
