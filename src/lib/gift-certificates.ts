import { randomInt } from "node:crypto";

/** Design and online-sales settings for a business's gift certificates. Everything has a default, so nothing is required. */
export type GiftCertSettings = {
  /** Letters at the start of every number, like RW in RW-AB12-CD34. */
  prefix?: string;
  /** Main colour of the certificate, as #rrggbb. */
  color?: string;
  headline?: string;
  /** The line under the amount. {company} becomes the business name. */
  goodToward?: string;
  /** Small line of services along the bottom of the front. */
  services?: string;
  /** Short line under the logo. */
  tagline?: string;
  terms?: string;
  /** The first line of "how to use it". */
  bookLine?: string;
  /** Print an "Authorized by" signature line on the back. */
  signatureLine?: boolean;
  /** Printed under the signature, e.g. "Jane Ross, Owner". */
  signerName?: string;
  /** Second colour of the front's gradient. Blank = a darker shade of the main colour. */
  color2?: string;
  /** Front: a gradient from the two colours, or one flat colour. */
  background?: "gradient" | "solid";
  /** Colour of the back's border, headings and numbers. Blank = a dark shade of the main colour. */
  accent?: string;
  font?: "sans" | "serif";
  /** business = the logo from Settings → Company, custom = one uploaded just for certificates, none = the business name only. */
  logoMode?: "business" | "custom" | "none";
  showWebsite?: boolean;
  /** Steps 2 and 3 on the back. */
  step2?: string;
  step3?: string;
  /** The QR code on the back. `website` follows the business's website automatically. */
  showQr?: boolean;
  qrTarget?: "website" | "booking" | "custom";
  qrUrl?: string;
  qrCaption?: string;
  online?: {
    enabled?: boolean;
    /** Amounts offered as quick picks, in whole dollars. */
    amounts?: number[];
    allowCustom?: boolean;
    minDollars?: number;
    maxDollars?: number;
    shippingEnabled?: boolean;
    shippingDollars?: number;
    intro?: string;
  };
};

export const GIFT_COLORS: { name: string; hex: string }[] = [
  { name: "Navy", hex: "#1f4373" },
  { name: "Teal", hex: "#0f766e" },
  { name: "Forest", hex: "#2f6b3a" },
  { name: "Charcoal", hex: "#2e3440" },
  { name: "Burgundy", hex: "#7a2336" },
  { name: "Plum", hex: "#5b3a7e" },
  { name: "Copper", hex: "#a0522d" },
];

const HEX = /^#[0-9a-fA-F]{6}$/;
const pickHex = (v: string | undefined) => (v && HEX.test(v) ? v.toLowerCase() : "");

export type ResolvedGiftSettings = Required<Omit<GiftCertSettings, "online">> & { online: Required<NonNullable<GiftCertSettings["online"]>> };

/** Two or three capital letters from the business name: "Ross' Washes" gives RW. */
export function defaultPrefix(name: string) {
  const words = name.replace(/[^A-Za-z0-9 ]/g, " ").split(/\s+/).filter(Boolean);
  const letters = (words.length > 1 ? words.slice(0, 3).map((w) => w[0]) : [...(words[0] ?? "GC")].slice(0, 2)).join("").toUpperCase();
  return letters.length >= 2 ? letters : "GC";
}

export function resolveGiftSettings(raw: GiftCertSettings | undefined, orgName: string): ResolvedGiftSettings {
  const o = raw?.online ?? {};
  const hex = (v: string | undefined, d: string) => (v && /^#[0-9a-fA-F]{6}$/.test(v) ? v : d);
  const amounts = (o.amounts ?? []).filter((n) => Number.isFinite(n) && n >= 1 && n <= 100000).map((n) => Math.round(n));
  return {
    prefix: (raw?.prefix ?? "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 4) || defaultPrefix(orgName),
    color: hex(raw?.color, GIFT_COLORS[0].hex),
    color2: pickHex(raw?.color2),
    background: raw?.background === "solid" ? "solid" : "gradient",
    accent: pickHex(raw?.accent),
    font: raw?.font === "serif" ? "serif" : "sans",
    logoMode: raw?.logoMode === "custom" || raw?.logoMode === "none" ? raw.logoMode : "business",
    showWebsite: raw?.showWebsite ?? true,
    step2: raw?.step2?.trim() || "Tell us the **certificate number** when you book.",
    step3: raw?.step3?.trim() || "Show this to your technician on the day. We take the value off your bill.",
    showQr: raw?.showQr ?? true,
    qrTarget: raw?.qrTarget === "booking" || raw?.qrTarget === "custom" ? raw.qrTarget : "website",
    qrUrl: raw?.qrUrl?.trim() ?? "",
    qrCaption: raw?.qrCaption?.trim() || "Scan to see our services and past work",
    headline: raw?.headline?.trim() || "Gift certificate",
    goodToward: raw?.goodToward?.trim() || "Good toward any {company} service",
    services: raw?.services?.trim() ?? "",
    tagline: raw?.tagline?.trim() ?? "",
    terms: raw?.terms?.trim() || "No expiry date. Not redeemable for cash.",
    bookLine: raw?.bookLine?.trim() || "Text to book:",
    signatureLine: raw?.signatureLine ?? true,
    signerName: raw?.signerName?.trim() ?? "",
    online: {
      enabled: o.enabled ?? false,
      amounts: amounts.length ? [...new Set(amounts)].sort((a, b) => a - b).slice(0, 8) : [50, 100, 150, 250],
      allowCustom: o.allowCustom ?? true,
      minDollars: Math.max(1, Math.round(o.minDollars ?? 25)),
      maxDollars: Math.min(100000, Math.max(Math.round(o.minDollars ?? 25), Math.round(o.maxDollars ?? 1000))),
      shippingEnabled: o.shippingEnabled ?? false,
      shippingDollars: Math.max(0, Math.min(500, o.shippingDollars ?? 3)),
      intro: o.intro?.trim() ?? "",
    },
  };
}

/** No 0/O, 1/I/L, so a code is easy to read out over the phone. */
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

export function makeCode(prefix: string) {
  const raw = Array.from({ length: 8 }, () => ALPHABET[randomInt(ALPHABET.length)]).join("");
  return `${prefix}-${raw.slice(0, 4)}-${raw.slice(4)}`;
}

/** Lets someone type a code loosely (lowercase, spaces, missing dashes) and still find it. */
export function normalizeCode(input: string) {
  const s = input.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const m = /^([A-Z0-9]{2,4})([A-Z0-9]{4})([A-Z0-9]{4})$/.exec(s);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : input.trim().toUpperCase();
}

export type GiftStatus = "draft" | "pending_payment" | "active" | "used" | "void";

export function remainingCents(c: { valueCents: number | null; usedCents: number }) {
  return Math.max(0, (c.valueCents ?? 0) - c.usedCents);
}

/** Darkens (negative) or lightens (positive) a #rrggbb colour by a fraction, for the certificate's gradient. */
export function shade(hex: string, amount: number) {
  const n = parseInt(hex.slice(1), 16);
  const ch = (v: number) => Math.max(0, Math.min(255, Math.round(amount < 0 ? v * (1 + amount) : v + (255 - v) * amount)));
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(ch);
  return `#${[r, g, b].map((v) => v.toString(16).padStart(2, "0")).join("")}`;
}

export function fillCompany(text: string, company: string) {
  return text.replace(/\{company\}/gi, company);
}

/** Splits an amount into the currency symbol and the number, so the symbol can be set small beside a big number: "$" + "550". */
export function moneyParts(cents: number | null, currency: string) {
  if (cents == null) return { symbol: "$", amount: "—" };
  const whole = cents % 100 === 0;
  const parts = new Intl.NumberFormat("en", { style: "currency", currency, currencyDisplay: "narrowSymbol", minimumFractionDigits: whole ? 0 : 2, maximumFractionDigits: whole ? 0 : 2 }).formatToParts(cents / 100);
  const symbol = parts.find((p) => p.type === "currency")?.value ?? "$";
  const amount = parts.filter((p) => p.type !== "currency").map((p) => p.value).join("");
  return { symbol, amount };
}

/** "$550.00" style text for the rows on the back of the certificate. */
export function moneyLine(cents: number | null, currency: string) {
  const { symbol, amount } = moneyParts(cents, currency);
  return `${symbol}${amount}${cents != null && cents % 100 === 0 ? ".00" : ""}`;
}

/** Colour of the back's border and headings. */
export function backInk(c: { color: string; accent: string }) {
  return c.accent || shade(c.color, -0.35);
}

/** True when white text on this colour would be hard to read. */
export function isLightColor(hexColor: string) {
  const n = parseInt(hexColor.slice(1), 16);
  const lin = (v: number) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const L = 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255);
  return L > 0.4;
}

/** The colours used on the front: text on the card, softer text, and the two ends of the background. */
export function frontPalette(c: { color: string; color2: string; background: "gradient" | "solid" }) {
  const end = c.color2 || shade(c.color, -0.45);
  const light = isLightColor(c.color) && (c.background === "solid" || isLightColor(end));
  return {
    start: c.background === "solid" ? c.color : shade(c.color, 0.06),
    mid: c.color,
    end: c.background === "solid" ? c.color : end,
    light,
    ink: light ? "#14202b" : "#ffffff",
    soft: light ? shade(c.color, -0.55) : shade(c.color, 0.62),
    rule: light ? "rgba(20,32,43,.28)" : "rgba(255,255,255,.28)",
    chip: light ? "rgba(20,32,43,.08)" : "rgba(255,255,255,.12)",
    chipBorder: light ? "rgba(20,32,43,.35)" : "rgba(255,255,255,.4)",
  };
}

/** `**certificate number**` in step text becomes bold. Returns plain parts so HTML and PDF draw it the same way. */
export function stepParts(text: string): { t: string; bold: boolean }[] {
  return text
    .split("**")
    .map((t, i) => ({ t, bold: i % 2 === 1 }))
    .filter((p) => p.t);
}
