"use client";
import { useRef, useState } from "react";
import { ImagePlus } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { PicturePicker } from "./picker";
import { Thumb } from "./thumb";
import { PICTURE_FILES, keepPicture } from "./upload";

/** Pick a picture: a new one from this device, or one that's already in the library. `alt` is what it's known to show. */
export function Picture({ value, onChange, label = "Picture" }: { value: string; onChange: (id: string, alt: string) => void; label?: string }) {
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [picking, setPicking] = useState(false);
  const take = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    const r = await keepPicture(f);
    setBusy(false);
    if (file.current) file.current.value = "";
    if ("problem" in r) toast.error(r.problem);
    else onChange(r.id, r.alt);
  };
  return (
    <div>
      <p className="mb-1.5 text-[13px] font-medium">{label}</p>
      <div className="flex items-center gap-3">
        {value ? (
          <Thumb id={value} className="h-16 w-24 shrink-0 rounded-md border border-border" />
        ) : (
          <span className="grid h-16 w-24 shrink-0 place-items-center rounded-md border border-dashed border-border-strong text-muted-foreground">
            <ImagePlus className="size-5" aria-hidden />
          </span>
        )}
        <input ref={file} type="file" accept={PICTURE_FILES} className="sr-only" tabIndex={-1} aria-label="Picture file" onChange={(e) => void take(e.target.files?.[0])} />
        <div className="flex flex-wrap items-center gap-2">
          {!value && (
            <Button type="button" size="sm" variant="secondary" loading={busy} onClick={() => file.current?.click()}>
              Upload
            </Button>
          )}
          <Button type="button" size="sm" variant="secondary" disabled={busy} onClick={() => setPicking(true)}>
            {value ? "Change" : "Choose from yours"}
          </Button>
          {value && (
            <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={() => onChange("", "")}>
              Remove
            </Button>
          )}
        </div>
      </div>
      <PicturePicker open={picking} onClose={() => setPicking(false)} onPick={(p) => onChange(p.id, p.alt)} />
    </div>
  );
}
