"use client";
import { useEffect, useRef, useState, useTransition } from "react";
import { Eraser, ImagePlus, PenLine, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { setGiftSignatureAction } from "../../gift-certificates/actions";

const W = 640;
const H = 200;

/** Crops transparent margins and scales a canvas so the saved signature is small and fills its box. */
function tight(src: HTMLCanvasElement, maxW = 600): string | null {
  const ctx = src.getContext("2d")!;
  const { width, height } = src;
  const px = ctx.getImageData(0, 0, width, height).data;
  let x0 = width, y0 = height, x1 = -1, y1 = -1;
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (px[(y * width + x) * 4 + 3] > 16) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) return null;
  const pad = 6;
  x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(width - 1, x1 + pad); y1 = Math.min(height - 1, y1 + pad);
  const w = x1 - x0 + 1, h = y1 - y0 + 1;
  const k = Math.min(1, maxW / w);
  const out = document.createElement("canvas");
  out.width = Math.max(1, Math.round(w * k));
  out.height = Math.max(1, Math.round(h * k));
  out.getContext("2d")!.drawImage(src, x0, y0, w, h, 0, 0, out.width, out.height);
  return out.toDataURL("image/png");
}

/** Turns a photo of a signature on white paper into dark ink on a transparent background. */
async function fromPhoto(file: File): Promise<string | null> {
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    const k = Math.min(1, 1000 / Math.max(img.naturalWidth, img.naturalHeight));
    const c = document.createElement("canvas");
    c.width = Math.max(1, Math.round(img.naturalWidth * k));
    c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const ctx = c.getContext("2d")!;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    const d = ctx.getImageData(0, 0, c.width, c.height);
    for (let i = 0; i < d.data.length; i += 4) {
      const lum = 0.299 * d.data[i] + 0.587 * d.data[i + 1] + 0.114 * d.data[i + 2];
      // Paper (light) fades to see-through, ink (dark) stays solid and is set to one dark blue-black.
      const a = Math.max(0, Math.min(255, Math.round(((215 - lum) / 120) * 255)));
      d.data[i] = 20; d.data[i + 1] = 30; d.data[i + 2] = 45; d.data[i + 3] = a;
    }
    ctx.putImageData(d, 0, 0);
    return tight(c);
  } finally {
    URL.revokeObjectURL(url);
  }
}

/** Sign with a finger or mouse, or upload a photo of a signature. Saved for every certificate. */
export function SignaturePad({ src, onChange }: { src: string | null; onChange: (dataUrl: string | null) => void }) {
  const [drawing, setDrawing] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [pending, start] = useTransition();
  const canvas = useRef<HTMLCanvasElement>(null);
  const last = useRef<{ x: number; y: number } | null>(null);
  const file = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!drawing) return;
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    ctx.clearRect(0, 0, W, H);
    ctx.lineWidth = 3.2;
    ctx.lineCap = "round";
    ctx.lineJoin = "round";
    ctx.strokeStyle = "#14202d";
  }, [drawing]);

  const point = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * W, y: ((e.clientY - r.top) / r.height) * H };
  };
  const down = (e: React.PointerEvent<HTMLCanvasElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const p = point(e);
    last.current = p;
    const ctx = e.currentTarget.getContext("2d")!;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 1.6, 0, Math.PI * 2);
    ctx.fillStyle = "#14202d";
    ctx.fill();
    setDirty(true);
  };
  const move = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (!last.current) return;
    const p = point(e);
    const ctx = e.currentTarget.getContext("2d")!;
    ctx.beginPath();
    ctx.moveTo(last.current.x, last.current.y);
    ctx.lineTo(p.x, p.y);
    ctx.stroke();
    last.current = p;
  };
  const up = () => {
    last.current = null;
  };
  const clear = () => {
    canvas.current?.getContext("2d")!.clearRect(0, 0, W, H);
    setDirty(false);
  };
  const save = (data: string | null) =>
    start(async () => {
      if (!data) {
        toast.error("Sign inside the box first.");
        return;
      }
      const r = await setGiftSignatureAction(data);
      if (r.ok) {
        onChange(data);
        setDrawing(false);
        setDirty(false);
        toast.success("Signature saved");
      } else toast.error(r.message ?? "Couldn't save the signature");
    });

  if (drawing) {
    return (
      <div className="space-y-2">
        <canvas
          ref={canvas}
          width={W}
          height={H}
          onPointerDown={down}
          onPointerMove={move}
          onPointerUp={up}
          onPointerCancel={up}
          aria-label="Sign here"
          className="w-full touch-none rounded-lg border border-border-strong bg-white"
          style={{ aspectRatio: `${W} / ${H}`, backgroundImage: "linear-gradient(transparent 74%, #cbd5df 74%, #cbd5df calc(74% + 1px), transparent calc(74% + 1px))" }}
        />
        <p className="text-[12.5px] text-muted-foreground">Sign with your finger or mouse. The line is a guide and isn&apos;t saved.</p>
        <div className="flex flex-wrap gap-2">
          <Button type="button" loading={pending} disabled={!dirty} onClick={() => canvas.current && save(tight(canvas.current))}>
            Save signature
          </Button>
          <Button type="button" variant="secondary" disabled={pending || !dirty} onClick={clear}>
            <Eraser /> Clear
          </Button>
          <Button type="button" variant="ghost" disabled={pending} onClick={() => setDrawing(false)}>
            Cancel
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-3">
      <div className="grid h-16 w-40 place-items-center rounded-md border border-border bg-white p-1">
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="Your signature" className="max-h-full max-w-full object-contain" />
        ) : (
          <span className="text-[12.5px] text-muted-foreground">No signature yet</span>
        )}
      </div>
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" disabled={pending} onClick={() => { setDirty(false); setDrawing(true); }}>
          <PenLine /> {src ? "Sign again" : "Sign here"}
        </Button>
        <input
          ref={file}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          className="sr-only"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (!f) return;
            fromPhoto(f)
              .then((d) => save(d))
              .catch(() => toast.error("We couldn't read that image."))
              .finally(() => {
                if (file.current) file.current.value = "";
              });
          }}
        />
        <Button type="button" variant="secondary" disabled={pending} onClick={() => file.current?.click()}>
          <ImagePlus /> Upload a photo
        </Button>
        {src && (
          <Button
            type="button"
            variant="danger-ghost"
            disabled={pending}
            onClick={() =>
              start(async () => {
                const r = await setGiftSignatureAction(null);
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
