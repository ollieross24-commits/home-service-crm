"use client";
import { useRef, useTransition } from "react";
import { ImagePlus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { toSmallImage } from "@/lib/small-image";
import { setGiftLogoAction } from "../../gift-certificates/actions";

/** Upload a logo used only on certificates. The business's normal logo is used until one is added. */
export function GiftLogoPicker({ src, onChange }: { src: string | null; onChange: (dataUrl: string | null) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [pending, start] = useTransition();
  const take = (files: FileList | null) => {
    const f = files?.[0];
    if (!f) return;
    if (!f.type.startsWith("image/")) return toast.error("Choose an image: PNG, JPG or WebP.");
    start(async () => {
      try {
        const data = await toSmallImage(f, 600);
        const r = await setGiftLogoAction(data);
        if (r.ok) {
          onChange(data);
          toast.success("Logo saved");
        } else toast.error(r.message ?? "Couldn't save the logo.");
      } catch {
        toast.error("We couldn't read that image. Try a PNG or JPG.");
      } finally {
        if (input.current) input.current.value = "";
      }
    });
  };
  return (
    <div className="flex items-center gap-3">
      {src ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={src} alt="Certificate logo" className="size-16 rounded-md border border-border bg-white object-contain p-1" />
      ) : (
        <div className="grid size-16 place-items-center rounded-md border border-dashed border-border-strong text-muted-foreground">
          <ImagePlus className="size-5" />
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <input ref={input} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" onChange={(e) => take(e.target.files)} />
        <Button type="button" variant="secondary" loading={pending} onClick={() => input.current?.click()}>
          {src ? "Replace" : "Upload a logo"}
        </Button>
        {src && (
          <Button
            type="button"
            variant="danger-ghost"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await setGiftLogoAction(null);
                if (r.ok) onChange(null);
                else toast.error(r.message ?? "Couldn't remove it");
              })
            }
          >
            <Trash2 /> Remove
          </Button>
        )}
      </div>
    </div>
  );
}
