"use client";
import { useEffect, useRef, useState } from "react";
import { Camera, CheckCircle2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import type { FormField, FormSettings } from "@/server/db/schema";
import { PHOTO_SEND_LIMIT, shrinkPhoto } from "@/lib/shrink-photo";
import { trackLead } from "./meta-pixel";

const MAX_PHOTOS = 6;
type Photo = { key: string; file: File; url: string };

type F = { publicId: string; name: string; fields: FormField[]; settings: FormSettings; orgName: string; orgPhone: string | null; metaPixelId?: string | null };

export function HostedForm({ form, embed, page, sent, error }: { form: F; embed: boolean; page: string | null; sent: boolean; error: string | null }) {
  const root = useRef<HTMLDivElement>(null);
  const [errors, setErrors] = useState<Record<string, string[]>>({});
  const [message, setMessage] = useState<string | null>(error);
  const [done, setDone] = useState<string | null>(sent ? form.settings.successMessage || "Thanks! We got your request." : null);
  const [busy, setBusy] = useState(false);
  const [photos, setPhotos] = useState<Record<string, Photo[]>>({});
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
    const attached = Object.entries(photos).flatMap(([id, list]) => list.map((p) => [id, p.file] as const));
    if (attached.reduce((n, [, f]) => n + f.size, 0) > PHOTO_SEND_LIMIT) {
      setMessage("Those photos are too big to send together. Remove one or two and try again.");
      setBusy(false);
      return;
    }
    let payload: BodyInit = JSON.stringify(body);
    const headers: Record<string, string> = { accept: "application/json" };
    if (attached.length) {
      // Photos go as a normal multipart post; checkbox answers repeat their name.
      const mp = new FormData();
      for (const [k, v] of Object.entries(body)) for (const x of Array.isArray(v) ? v : [v]) mp.append(Array.isArray(v) ? `${k}[]` : k, String(x));
      for (const [id, file] of attached) mp.append(id, file, file.name);
      payload = mp;
    } else headers["content-type"] = "application/json";
    try {
      const res = await fetch(`/api/forms/${form.publicId}`, { method: "POST", headers, body: payload });
      const j = (await res.json()) as { ok: boolean; message: string; fieldErrors?: Record<string, string[]>; redirectUrl?: string | null };
      if (j.ok) {
        trackLead(form.name);
        if (j.redirectUrl && /^https?:\/\//i.test(j.redirectUrl)) {
          if (embed) window.parent.postMessage({ type: "crm-form-redirect", form: form.publicId, url: j.redirectUrl }, "*");
          // Give the ad pixel a moment to send the Lead before leaving the page.
          else setTimeout(() => (window.location.href = j.redirectUrl!), window.fbq ? 400 : 0);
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
                if (f.type === "photos")
                  return (
                    <PhotoPicker
                      key={f.id}
                      field={f}
                      label={label}
                      error={err}
                      photos={photos[f.id] ?? []}
                      onChange={(list) => setPhotos((cur) => ({ ...cur, [f.id]: list }))}
                      onProblem={setMessage}
                    />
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

/** Pick or take photos. Each one is shrunk on the phone as soon as it's picked, so sending is quick. */
function PhotoPicker({ field, label, error, photos, onChange, onProblem }: { field: FormField; label: React.ReactNode; error?: string; photos: Photo[]; onChange: (p: Photo[]) => void; onProblem: (m: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [working, setWorking] = useState(false);
  const id = `q-${field.id}`;
  async function add(list: FileList | null) {
    if (!list?.length) return;
    setWorking(true);
    onProblem(null);
    const room = MAX_PHOTOS - photos.length;
    const picked = [...list].filter((f) => f.type.startsWith("image/") || /\.(heic|heif)$/i.test(f.name)).slice(0, room);
    const next: Photo[] = [];
    let skipped = list.length - picked.length;
    for (const f of picked) {
      const small = await shrinkPhoto(f);
      if (!small) skipped++;
      else next.push({ key: `${f.name}-${f.lastModified}-${Math.random()}`, file: small, url: URL.createObjectURL(small) });
    }
    onChange([...photos, ...next]);
    if (skipped) onProblem(list.length > room ? `Up to ${MAX_PHOTOS} photos. The rest weren't added.` : "Some of those couldn't be added. Try a JPG or PNG.");
    setWorking(false);
    if (input.current) input.current.value = "";
  }
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13.5px] font-medium">{label}</legend>
      <div className="grid grid-cols-3 gap-2 sm:grid-cols-4">
        {photos.map((p, i) => (
          <div key={p.key} className="relative aspect-square overflow-hidden rounded-lg border border-border bg-surface-2">
            {/* eslint-disable-next-line @next/next/no-img-element -- a local preview of the picked file */}
            <img src={p.url} alt={`Photo ${i + 1}`} className="size-full object-cover" />
            <button
              type="button"
              onClick={() => {
                URL.revokeObjectURL(p.url);
                onChange(photos.filter((x) => x !== p));
              }}
              className="absolute right-1 top-1 grid size-7 place-items-center rounded-full bg-black/60 text-white hover:bg-black/75"
              aria-label={`Remove photo ${i + 1}`}
            >
              <X className="size-4" aria-hidden />
            </button>
          </div>
        ))}
        {photos.length < MAX_PHOTOS && (
          <label htmlFor={id} className="flex aspect-square cursor-pointer flex-col items-center justify-center gap-1.5 rounded-lg border border-dashed border-border-strong text-center text-[12.5px] font-medium text-muted-foreground hover:border-primary hover:text-foreground has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring">
            <Camera className="size-6" aria-hidden />
            {working ? "Adding…" : photos.length ? "Add more" : "Add photos"}
            <input ref={input} id={id} type="file" accept="image/*,.heic,.heif" multiple className="sr-only" onChange={(e) => add(e.target.files)} disabled={working} aria-invalid={!!error} aria-label={`${field.label}: add photos`} />
          </label>
        )}
      </div>
      <p className="mt-1.5 text-[12.5px] text-muted-foreground">{photos.length ? `${photos.length} of ${MAX_PHOTOS}` : `Up to ${MAX_PHOTOS}. Take them now or pick from your phone.`}</p>
      {error && <p className="mt-1 text-[12.5px] text-danger">{error}</p>}
    </fieldset>
  );
}
