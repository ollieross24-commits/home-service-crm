"use client";
import { useRef, useState, useTransition } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import { setLogoAction } from "./actions";

const MAX_SIDE = 512;

/** Shrinks the picture in the browser so what we store and send in emails stays small. Keeps transparency. */
async function toSmallImage(file: File): Promise<string> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth || MAX_SIDE, img.naturalHeight || MAX_SIDE));
    const w = Math.max(1, Math.round((img.naturalWidth || MAX_SIDE) * scale));
    const h = Math.max(1, Math.round((img.naturalHeight || MAX_SIDE) * scale));
    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    canvas.getContext("2d")!.drawImage(img, 0, 0, w, h);
    const png = canvas.toDataURL("image/png");
    // Photos make big PNGs; WebP keeps them well under the upload limit.
    return png.length < 700_000 ? png : canvas.toDataURL("image/webp", 0.9);
  } finally {
    URL.revokeObjectURL(url);
  }
}

export function LogoDrop({ current, canEdit }: { current: string | null; canEdit: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [src, setSrc] = useState(current);
  const [drag, setDrag] = useState(false);
  const [pending, start] = useTransition();

  function take(files: FileList | null) {
    const f = files?.[0];
    if (!f) return;
    if (!f.type.startsWith("image/")) return toast.error("Choose an image: PNG, JPG, WebP or SVG.");
    if (f.size > 15 * 1024 * 1024) return toast.error("That image is over 15 MB.");
    start(async () => {
      try {
        const data = await toSmallImage(f);
        const r = await setLogoAction(data);
        if (r.ok) {
          setSrc(data);
          toast.success("Logo saved");
        } else toast.error(r.message ?? "Couldn't save the logo.");
      } catch {
        toast.error("We couldn't read that image. Try a PNG or JPG.");
      } finally {
        if (input.current) input.current.value = "";
      }
    });
  }

  return (
    <div className="space-y-1.5">
      <p className="text-[13px] font-medium">Logo</p>
      <div className="flex items-center gap-3">
        <label
          onDragOver={(e) => {
            e.preventDefault();
            if (canEdit) setDrag(true);
          }}
          onDragLeave={() => setDrag(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDrag(false);
            if (canEdit) take(e.dataTransfer.files);
          }}
          className={cn(
            "flex min-h-24 flex-1 items-center gap-3 rounded-lg border-2 border-dashed border-border-strong px-4 py-3 transition-colors",
            canEdit && "cursor-pointer hover:border-primary hover:bg-primary-soft/40",
            drag && "border-primary bg-primary-soft/60",
          )}
        >
          {src ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={src} alt="Your logo" className="size-16 shrink-0 rounded-md border border-border bg-white object-contain p-1" />
          ) : (
            <span className="grid size-16 shrink-0 place-items-center rounded-md bg-surface-2 text-primary">
              <ImagePlus className="size-6" aria-hidden />
            </span>
          )}
          <span className="min-w-0 text-[13px]">
            <span className="block font-medium">{pending ? "Saving…" : src ? "Drop a new logo to replace it" : "Drop your logo here"}</span>
            <span className="block text-muted-foreground">or tap to choose a file. PNG, JPG, WebP or SVG.</span>
          </span>
          <input ref={input} type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" className="sr-only" aria-label="Logo file" disabled={!canEdit || pending} onChange={(e) => take(e.target.files)} />
        </label>
        {src && canEdit && (
          <Button
            type="button"
            variant="ghost"
            size="icon"
            aria-label="Remove logo"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await setLogoAction(null);
                if (r.ok) {
                  setSrc(null);
                  toast.success("Logo removed");
                } else toast.error(r.message ?? "Couldn't remove the logo.");
              })
            }
          >
            <Trash2 />
          </Button>
        )}
      </div>
    </div>
  );
}
