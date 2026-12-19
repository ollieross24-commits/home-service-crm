"use client";
import { forwardRef, useEffect, useImperativeHandle, useRef } from "react";
import { Eraser } from "lucide-react";
import { Button } from "@/components/ui/button";

export type SignaturePadHandle = { isEmpty: () => boolean; toDataUrl: () => string; clear: () => void };

/**
 * Finger/mouse box. Exposes isEmpty/toDataUrl/clear via ref. With `printName` it is for printing a name by hand: a tall box with a
 * writing line and a faint prompt, sized for a thumb on a phone.
 */
export const SignaturePad = forwardRef<SignaturePadHandle, { label?: string; printName?: boolean; ariaLabel?: string }>(function SignaturePad({ label = "Signature", printName = false, ariaLabel }, ref) {
  const hint = useRef<HTMLSpanElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drawn = useRef(false);
  useImperativeHandle(ref, () => ({
    isEmpty: () => !drawn.current,
    toDataUrl: () => canvas.current!.toDataURL("image/png"),
    clear: () => {
      const c = canvas.current!;
      c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
      drawn.current = false;
      if (hint.current) hint.current.style.display = "";
    },
  }));
  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const ctx = c.getContext("2d")!;
    const ratio = window.devicePixelRatio || 1;
    c.width = c.offsetWidth * ratio;
    c.height = c.offsetHeight * ratio;
    ctx.scale(ratio, ratio);
    ctx.lineWidth = printName ? 3 : 2.2;
    ctx.lineCap = "round";
    ctx.strokeStyle = "#111827";
    let down = false;
    const pos = (e: PointerEvent) => {
      const r = c.getBoundingClientRect();
      return [e.clientX - r.left, e.clientY - r.top] as const;
    };
    const start = (e: PointerEvent) => {
      e.preventDefault();
      if (hint.current) hint.current.style.display = "none";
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
    c.addEventListener("pointercancel", end);
    c.addEventListener("pointerdown", start);
    c.addEventListener("pointermove", move);
    c.addEventListener("pointerup", end);
    c.addEventListener("pointerleave", end);
    return () => {
      c.removeEventListener("pointerdown", start);
      c.removeEventListener("pointermove", move);
      c.removeEventListener("pointerup", end);
      c.removeEventListener("pointerleave", end);
      c.removeEventListener("pointercancel", end);
    };
  }, []);
  return (
    <div>
      <div className="mb-1 flex items-center justify-between">
        <span className="text-[13px] font-medium">{label}</span>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => {
            const c = canvas.current!;
            c.getContext("2d")!.clearRect(0, 0, c.width, c.height);
            drawn.current = false;
            if (hint.current) hint.current.style.display = "";
          }}
        >
          <Eraser /> Clear
        </Button>
      </div>
      <div className="relative">
        <canvas ref={canvas} className={`w-full touch-none select-none rounded-md border border-border-strong bg-white ${printName ? "h-48 sm:h-40" : "h-36"}`} style={{ touchAction: "none" }} aria-label={ariaLabel ?? (printName ? "Print your name here" : "Draw your signature")} />
        {printName && (
          <>
            <span aria-hidden className="pointer-events-none absolute inset-x-4 bottom-10 border-b-2 border-dashed border-zinc-300" />
            <span ref={hint} aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 -translate-y-1/2 text-center text-[15px] text-zinc-400">
              Print your name here with your finger
            </span>
          </>
        )}
      </div>
    </div>
  );
});
