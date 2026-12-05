/**
 * Light mockups drawn on a photo of the customer's house. Strands are polylines in photo coordinates (0–1 on each
 * axis, so they stay put at any display size). Bulbs are spaced along each strand; the photo can be darkened to
 * evening and the bulbs given a glow. Rendering works on any 2D canvas context (browser only).
 */

export type Pt = [number, number];

export const STRAND_STYLES = ["c9", "mini", "permanent", "icicle", "garland"] as const;
export type StrandStyle = (typeof STRAND_STYLES)[number];
export const STYLE_LABEL: Record<StrandStyle, string> = {
  c9: "C9 bulbs",
  mini: "Mini lights",
  permanent: "Permanent (pucks)",
  icicle: "Icicles",
  garland: "Garland",
};

/** Bulb size and spacing per style, as a share of the photo width. */
const STYLE_SPEC: Record<StrandStyle, { radius: number; spacing: number }> = {
  c9: { radius: 0.0045, spacing: 0.016 },
  mini: { radius: 0.0022, spacing: 0.008 },
  permanent: { radius: 0.0035, spacing: 0.02 },
  icicle: { radius: 0.0018, spacing: 0.01 },
  garland: { radius: 0.0025, spacing: 0.009 },
};

export const PALETTES = {
  warm: { label: "Warm white", colors: ["#ffd9a0"] },
  cool: { label: "Cool white", colors: ["#eaf4ff"] },
  multi: { label: "Multicolour", colors: ["#ff3b30", "#34c759", "#0a84ff", "#ffcc00", "#ff9f0a"] },
  red_green: { label: "Red & green", colors: ["#ff3b30", "#30d158"] },
  red_white: { label: "Candy cane", colors: ["#ff3b30", "#fff4e0"] },
  blue_white: { label: "Blue & white", colors: ["#0a84ff", "#eaf4ff"] },
  purple: { label: "Purple", colors: ["#bf5af2"] },
  orange_purple: { label: "Halloween", colors: ["#ff9f0a", "#bf5af2"] },
  red_white_blue: { label: "Red, white & blue", colors: ["#ff3b30", "#fff4e0", "#0a84ff"] },
} as const;
export type Palette = keyof typeof PALETTES;
export const PALETTE_KEYS = Object.keys(PALETTES) as Palette[];

export const PATTERNS = ["solid", "alternate", "pairs", "every_third"] as const;
export type Pattern = (typeof PATTERNS)[number];
export const PATTERN_LABEL: Record<Pattern, string> = { solid: "Steady", alternate: "Alternating", pairs: "Pairs", every_third: "Every third bulb lit brighter" };

export type Strand = {
  id: string;
  points: Pt[];
  style: StrandStyle;
  palette: Palette;
  /** A single custom colour instead of the palette (permanent lights can be any colour). */
  custom?: string | null;
  pattern: Pattern;
  /** 0.5 – 2, multiplies bulb size. */
  size: number;
};

export type MockupDesign = {
  strands: Strand[];
  /** 0 = photo as taken, 1 = full night. */
  night: number;
  /** 0.5 – 1.5 photo brightness. */
  brightness: number;
  /** 0 – 1 glow around bulbs. */
  glow: number;
};

export const DEFAULT_DESIGN: MockupDesign = { strands: [], night: 0.6, brightness: 1, glow: 0.6 };

export type Bulb = { x: number; y: number; r: number; color: string; strength: number };

/**
 * Places bulbs along every strand, evenly spaced along its length (in pixels of a w × h image). Icicles hang drops
 * below the line; the colour follows the palette and pattern.
 */
export function placeBulbs(strand: Strand, w: number, h: number): Bulb[] {
  const spec = STYLE_SPEC[strand.style];
  const spacing = spec.spacing * w;
  const r = spec.radius * w * strand.size;
  const colors = strand.custom ? [strand.custom] : [...PALETTES[strand.palette].colors];
  const px = strand.points.map(([x, y]) => [x * w, y * h] as Pt);
  const out: Bulb[] = [];
  let carry = 0;
  let i = 0;
  const colorAt = (n: number) => {
    if (strand.pattern === "pairs") return colors[Math.floor(n / 2) % colors.length];
    if (strand.pattern === "alternate" || colors.length > 1) return colors[n % colors.length];
    return colors[0];
  };
  const push = (x: number, y: number) => {
    const strength = strand.pattern === "every_third" ? (i % 3 === 0 ? 1 : 0.55) : 1;
    out.push({ x, y, r, color: colorAt(i), strength });
    if (strand.style === "icicle") {
      // Drops of varying length under each point.
      const drops = 2 + (i % 3);
      for (let d = 1; d <= drops; d++) out.push({ x, y: y + d * spacing * 0.9, r: r * 0.9, color: colorAt(i), strength: strength * (1 - d * 0.12) });
    }
    i++;
  };
  for (let s = 1; s < px.length; s++) {
    const [ax, ay] = px[s - 1];
    const [bx, by] = px[s];
    const len = Math.hypot(bx - ax, by - ay);
    if (len === 0) continue;
    let t = carry;
    while (t <= len) {
      push(ax + ((bx - ax) * t) / len, ay + ((by - ay) * t) / len);
      t += spacing;
    }
    carry = t - len;
  }
  return out;
}

/** Strand length as a share of the photo width (for a rough footage read-out once the width is known). */
export function strandLength(points: readonly Pt[], aspect: number) {
  let total = 0;
  for (let i = 1; i < points.length; i++) total += Math.hypot(points[i][0] - points[i - 1][0], (points[i][1] - points[i - 1][1]) / aspect);
  return total;
}

type Ctx = {
  canvas: { width: number; height: number };
  drawImage(img: unknown, x: number, y: number, w: number, h: number): void;
  fillRect(x: number, y: number, w: number, h: number): void;
  beginPath(): void;
  arc(x: number, y: number, r: number, a: number, b: number): void;
  fill(): void;
  save(): void;
  restore(): void;
  createRadialGradient(x0: number, y0: number, r0: number, x1: number, y1: number, r1: number): { addColorStop(o: number, c: string): void };
  fillStyle: unknown;
  filter: string;
  globalCompositeOperation: string;
  globalAlpha: number;
};

/** Draws the photo, the evening tint and every strand with its glow. */
export function renderMockup(ctx: Ctx, img: unknown, design: MockupDesign) {
  const { width: w, height: h } = ctx.canvas;
  ctx.save();
  ctx.filter = `brightness(${design.brightness * (1 - design.night * 0.55)}) saturate(${1 - design.night * 0.35})`;
  ctx.drawImage(img, 0, 0, w, h);
  ctx.restore();
  if (design.night > 0) {
    ctx.save();
    ctx.globalAlpha = design.night * 0.35;
    ctx.fillStyle = "#0b1a3a";
    ctx.fillRect(0, 0, w, h);
    ctx.restore();
  }
  const bulbs = design.strands.flatMap((s) => placeBulbs(s, w, h));
  if (design.glow > 0) {
    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    for (const b of bulbs) {
      const gr = b.r * (4 + design.glow * 8);
      const g = ctx.createRadialGradient(b.x, b.y, 0, b.x, b.y, gr);
      g.addColorStop(0, hexA(b.color, 0.55 * design.glow * b.strength));
      g.addColorStop(1, hexA(b.color, 0));
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(b.x, b.y, gr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }
  for (const b of bulbs) {
    ctx.save();
    ctx.globalAlpha = 0.6 + 0.4 * b.strength;
    ctx.fillStyle = b.color;
    ctx.beginPath();
    ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#ffffff";
    ctx.globalAlpha = 0.5 * b.strength;
    ctx.beginPath();
    ctx.arc(b.x - b.r * 0.25, b.y - b.r * 0.25, b.r * 0.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
}

/** "#ff9f0a" + alpha → "rgba(255,159,10,a)". */
export function hexA(hex: string, a: number) {
  const n = parseInt(hex.slice(1), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${Math.max(0, Math.min(1, a)).toFixed(3)})`;
}
