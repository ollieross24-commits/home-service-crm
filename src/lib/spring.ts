/**
 * A tiny spring, described the way Apple's tools describe it: a damping ratio (1 = no overshoot,
 * below 1 = bounce) and a response in seconds (how quickly it gets there). It always starts from
 * where the thing is on screen and keeps the velocity it already has, so it can be grabbed or
 * redirected at any moment without a jump.
 */
export type SpringOptions = { damping?: number; response?: number; velocity?: number; onUpdate: (v: number) => void; onDone?: () => void };

export function springTo(from: number, to: number, o: SpringOptions) {
  const damping = o.damping ?? 1;
  const response = o.response ?? 0.35;
  const stiffness = (2 * Math.PI / response) ** 2;
  const friction = (4 * Math.PI * damping) / response;
  let x = from;
  let v = o.velocity ?? 0;
  let last = performance.now();
  let raf = 0;
  let stopped = false;
  const reduce = typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  if (reduce) {
    o.onUpdate(to);
    o.onDone?.();
    return { stop() {}, value: () => to, velocity: () => 0 };
  }
  const step = (now: number) => {
    if (stopped) return;
    // Small fixed sub-steps keep stiff springs stable on slow frames.
    let dt = Math.min(0.064, (now - last) / 1000);
    last = now;
    while (dt > 0) {
      const h = Math.min(dt, 1 / 240);
      const a = -stiffness * (x - to) - friction * v;
      v += a * h;
      x += v * h;
      dt -= h;
    }
    if (Math.abs(x - to) < 0.3 && Math.abs(v) < 8) {
      o.onUpdate(to);
      o.onDone?.();
      return;
    }
    o.onUpdate(x);
    raf = requestAnimationFrame(step);
  };
  raf = requestAnimationFrame(step);
  return {
    stop() {
      stopped = true;
      cancelAnimationFrame(raf);
    },
    value: () => x,
    velocity: () => v,
  };
}

/** Where a flick would come to rest, using the same deceleration curve as scrolling. */
export function project(velocity: number, decelerationRate = 0.998) {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

/** Past an edge the element follows less and less, like pulling against something elastic. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55) {
  return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot)) || 0;
}
