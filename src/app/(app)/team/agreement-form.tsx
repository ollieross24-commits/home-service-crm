"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { FileUp, FileText, X } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Alert } from "@/components/ui/misc";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { DialogBody, DialogFooter } from "@/components/ui/dialog";

export type AgreementDraft = { id?: string; title: string; body: string | null; required: boolean; fileName: string | null; assignedUserIds: string[] | null };

/**
 * Add or edit an onboarding agreement: paste the text, upload your own PDF, or both. People read it in full and sign by
 * printing their name. A PDF someone has already signed can't be swapped.
 */
export function AgreementForm({ draft, people, onDone }: { draft: AgreementDraft; people: { userId: string; name: string }[]; onDone: () => void }) {
  const router = useRouter();
  const [title, setTitle] = useState(draft.title);
  const [body, setBody] = useState(draft.body ?? "");
  const [required, setRequired] = useState(draft.required);
  const [file, setFile] = useState<File | null>(null);
  const [removeFile, setRemoveFile] = useState(false);
  const [only, setOnly] = useState<string[] | null>(draft.assignedUserIds);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const hasPdf = Boolean(file) || (Boolean(draft.fileName) && !removeFile);

  async function save() {
    setErr(null);
    if (!title.trim()) return setErr("Give it a title.");
    if (!body.trim() && !hasPdf) return setErr("Upload a PDF or paste the agreement text.");
    if (only && only.length === 0) return setErr("Pick who has to sign it, or choose everyone.");
    if (file && file.size > 4_000_000) return setErr("PDFs can be up to 4 MB. Try compressing it.");
    setBusy(true);
    try {
      const fd = new FormData();
      if (draft.id) fd.set("id", draft.id);
      fd.set("title", title);
      fd.set("body", body);
      fd.set("required", String(required));
      if (removeFile && !file) fd.set("removeFile", "true");
      if (file) fd.set("file", file);
      if (only) fd.set("assigned", JSON.stringify(only));
      const res = await fetch("/api/onboarding/agreements", { method: "POST", body: fd });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string };
      if (!res.ok || !data.ok) {
        setErr(data.error ?? "Couldn't save it. Try again.");
        return;
      }
      toast.success("Saved");
      router.refresh();
      onDone();
    } catch {
      setErr("Couldn't reach the server. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <DialogBody className="space-y-4">
        <Field label="Title" required>
          <Input value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Contractor agreement" />
        </Field>
        <Field label="Your own PDF" hint="Up to 4 MB. Kept exactly as uploaded. People read it, then print their name to sign, and their signed copy is your PDF plus a signature page.">
          {hasPdf ? (
            <div className="flex items-center gap-2 rounded-md border border-border bg-muted/40 px-3 py-2 text-[14px]">
              <FileText className="size-4 shrink-0 text-primary" aria-hidden />
              <span className="min-w-0 flex-1 truncate">{file?.name ?? draft.fileName}</span>
              <Button type="button" size="icon" variant="ghost" aria-label="Remove the PDF" onClick={() => (file ? setFile(null) : setRemoveFile(true))}>
                <X />
              </Button>
            </div>
          ) : (
            <label className="flex cursor-pointer items-center justify-center gap-2 rounded-md border border-dashed border-border px-4 py-5 text-[14px] text-muted-foreground hover:bg-muted/40">
              <FileUp className="size-4" aria-hidden />
              <span>Choose a PDF</span>
              <input
                type="file"
                accept="application/pdf,.pdf"
                className="sr-only"
                aria-label="Upload agreement PDF"
                onChange={(e) => {
                  setFile(e.target.files?.[0] ?? null);
                  setRemoveFile(false);
                }}
              />
            </label>
          )}
        </Field>
        <Field label={hasPdf ? "Notes to show above the PDF (optional)" : "Or paste the agreement text"} hint={hasPdf ? undefined : "Use this if you don't have a PDF. A copy of exactly what they signed is kept."}>
          <Textarea value={body} onChange={(e) => setBody(e.target.value)} rows={hasPdf ? 3 : 10} />
        </Field>
        <fieldset className="space-y-2">
          <legend className="text-[13.5px] font-medium">Who signs it</legend>
          <label className="flex min-h-9 items-center gap-2 text-[14px]">
            <input type="radio" name="audience" checked={only === null} onChange={() => setOnly(null)} /> Everyone
          </label>
          <label className="flex min-h-9 items-center gap-2 text-[14px]">
            <input type="radio" name="audience" checked={only !== null} onChange={() => setOnly((o) => o ?? [])} /> Only certain people
          </label>
          {only && (
            <ul className="max-h-48 space-y-1 overflow-y-auto rounded-md border border-border p-2">
              {people.map((p) => (
                <li key={p.userId}>
                  <label className="flex min-h-9 items-center gap-3 text-[14px]">
                    <Checkbox checked={only.includes(p.userId)} onCheckedChange={(v) => setOnly((o) => (v === true ? [...(o ?? []), p.userId] : (o ?? []).filter((x) => x !== p.userId)))} />
                    {p.name}
                  </label>
                </li>
              ))}
            </ul>
          )}
        </fieldset>
        <label className="flex items-center gap-2 text-[13.5px]">
          <Checkbox checked={required} onCheckedChange={(v) => setRequired(v === true)} /> Required before they start
        </label>
        {err && <Alert tone="danger">{err}</Alert>}
      </DialogBody>
      <DialogFooter>
        <Button type="button" variant="ghost" onClick={onDone}>
          Cancel
        </Button>
        <Button type="button" loading={busy} onClick={save}>
          Save
        </Button>
      </DialogFooter>
    </>
  );
}
