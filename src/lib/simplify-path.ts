/** Douglas–Peucker line simplification on screen points. Returns the indexes to keep. */
export function simplifyIndexes(pts: { x: number; y: number }[], tolerance: number): number[] {
  if (pts.length <= 2) return pts.map((_, i) => i);
  const keep = new Uint8Array(pts.length);
  keep[0] = 1;
  keep[pts.length - 1] = 1;
  const stack: [number, number][] = [[0, pts.length - 1]];
  const tol2 = tolerance * tolerance;
  while (stack.length) {
    const [a, b] = stack.pop()!;
    let worst = -1;
    let worstD = tol2;
    for (let i = a + 1; i < b; i++) {
      const d = segDist2(pts[i], pts[a], pts[b]);
      if (d > worstD) {
        worst = i;
        worstD = d;
      }
    }
    if (worst > 0) {
      keep[worst] = 1;
      stack.push([a, worst], [worst, b]);
    }
  }
  const out: number[] = [];
  keep.forEach((k, i) => k && out.push(i));
  return out;
}

function segDist2(p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const len = dx * dx + dy * dy;
  let t = len ? ((p.x - a.x) * dx + (p.y - a.y) * dy) / len : 0;
  t = Math.max(0, Math.min(1, t));
  const x = a.x + t * dx - p.x;
  const y = a.y + t * dy - p.y;
  return x * x + y * y;
}

/**
 * Turns a freehand stroke into a territory outline: drops the jitter, keeps the corners,
 * and caps the count so the shape stays easy to adjust by hand.
 */
export function strokeToOutline(pts: { x: number; y: number }[], maxPoints = 24): number[] {
  if (pts.length < 3) return pts.map((_, i) => i);
  let tol = 7;
  let idx = simplifyIndexes(pts, tol);
  while (idx.length > maxPoints && tol < 200) {
    tol *= 1.5;
    idx = simplifyIndexes(pts, tol);
  }
  // A closed loop ends where it started; the last point would duplicate the first.
  if (idx.length > 3) {
    const f = pts[idx[0]];
    const l = pts[idx[idx.length - 1]];
    if (Math.hypot(f.x - l.x, f.y - l.y) < 12) idx.pop();
  }
  return idx;
}
