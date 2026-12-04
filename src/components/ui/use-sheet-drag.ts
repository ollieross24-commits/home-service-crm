"use client";
import { useEffect, useRef } from "react";
import { project, rubberband, springTo } from "@/lib/spring";

/**
 * Lets a bottom sheet be pulled down to close, the way iOS sheets work. The sheet follows the finger 1:1
 * from wherever it was grabbed, resists being pulled up, and on release a flick or a long pull closes it
 * while anything else springs back. Grabbing it again mid-animation picks it up from where it is.
 *
 * Only the grab handle and the header start a drag (they carry `data-sheet-handle`), so scrolling the
 * content still scrolls. Wide screens are left alone.
 */
export function useSheetDrag<T extends HTMLElement>(onDismiss: () => void, enabled = true) {
  const ref = useRef<T>(null);
  const dismiss = useRef(onDismiss);
  useEffect(() => {
    dismiss.current = onDismiss;
  }, [onDismiss]);

  useEffect(() => {
    const el = ref.current;
    if (!el || !enabled) return;
    const narrow = () => window.matchMedia("(max-width: 639px)").matches;
    let y = 0;
    let anim: ReturnType<typeof springTo> | null = null;
    let drag: { id: number; startY: number; startOffset: number; samples: { t: number; y: number }[]; live: boolean } | null = null;
    const set = (v: number) => {
      y = v;
      el.style.transform = v ? `translateY(${v}px)` : "";
      el.parentElement?.style.setProperty("--sheet-progress", String(Math.max(0, 1 - v / Math.max(1, el.offsetHeight))));
    };

    const down = (e: PointerEvent) => {
      if (!narrow() || e.button !== 0) return;
      const target = e.target as HTMLElement;
      if (!target.closest("[data-sheet-handle]") || target.closest("button, a, input, textarea, select")) return;
      // Grabbing a sheet mid-animation picks it up exactly where it is.
      const startOffset = anim ? anim.value() : y;
      anim?.stop();
      anim = null;
      drag = { id: e.pointerId, startY: e.clientY, startOffset, samples: [{ t: e.timeStamp, y: e.clientY }], live: false };
    };
    const move = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      const dy = e.clientY - drag.startY;
      // Hysteresis: a few pixels of movement before it counts as a drag, so taps stay taps.
      if (!drag.live) {
        if (Math.abs(dy) < 6) return;
        drag.live = true;
        drag.startY = e.clientY;
        el.setPointerCapture(e.pointerId);
      }
      e.preventDefault();
      const raw = drag.startOffset + (e.clientY - drag.startY);
      set(raw < 0 ? rubberband(raw, el.offsetHeight) : raw);
      drag.samples.push({ t: e.timeStamp, y: e.clientY });
      if (drag.samples.length > 6) drag.samples.shift();
    };
    const up = (e: PointerEvent) => {
      if (!drag || e.pointerId !== drag.id) return;
      const d = drag;
      drag = null;
      if (!d.live) return;
      const a = d.samples[0];
      const b = d.samples[d.samples.length - 1];
      const velocity = b.t > a.t ? ((b.y - a.y) / (b.t - a.t)) * 1000 : 0;
      const h = el.offsetHeight;
      const close = y + project(velocity) > h * 0.5;
      // A flick carries momentum, so it may overshoot a touch; a plain release settles without bounce.
      anim = springTo(y, close ? h : 0, {
        velocity,
        damping: Math.abs(velocity) > 600 ? 0.85 : 1,
        response: 0.32,
        onUpdate: set,
        onDone: () => {
          anim = null;
          if (close) {
            el.dataset.dismissed = "1";
            dismiss.current();
          }
        },
      });
    };
    el.addEventListener("pointerdown", down);
    el.addEventListener("pointermove", move);
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    return () => {
      anim?.stop();
      el.removeEventListener("pointerdown", down);
      el.removeEventListener("pointermove", move);
      el.removeEventListener("pointerup", up);
      el.removeEventListener("pointercancel", up);
    };
  }, [enabled]);

  return ref;
}
