/**
 * Before and after photos: the looks a business can pick from, and how a job's photos pair up. Kept free of the
 * database and of React so it can be tested and shared by the settings preview, the invoice and the customer's job page.
 */

export const BA_LAYOUTS = [
  { key: "side_by_side", name: "Side by side", about: "Before and after, next to each other" },
  { key: "slider", name: "Drag to compare", about: "Slide to reveal the after. Prints side by side" },
  { key: "stacked", name: "Stacked", about: "Full width, before over after" },
  { key: "polaroid", name: "Polaroids", about: "Two snapshots with a little tilt" },
  { key: "diagonal", name: "Diagonal split", about: "One photo cut corner to corner" },
  { key: "filmstrip", name: "Film strip", about: "Dark strip, frame by frame" },
] as const;

export type BaLayout = (typeof BA_LAYOUTS)[number]["key"];

export const BA_KEYS = BA_LAYOUTS.map((l) => l.key) as [BaLayout, ...BaLayout[]];
export const DEFAULT_BA_LAYOUT: BaLayout = "slider";

export const isBaLayout = (v: unknown): v is BaLayout => typeof v === "string" && (BA_KEYS as string[]).includes(v);

/** What one invoice can say about its photos: follow the business's default, leave them off, or use a look of its own. */
export type InvoiceBa = BaLayout | "none" | null;

/**
 * The look to print on an invoice, or null for no photos. An invoice's own choice wins over the business's default,
 * which is "off" until the business turns it on.
 */
export function invoiceBaLayout(own: string | null | undefined, defaults: { layout?: string | null; onInvoices?: boolean | null } | null | undefined): BaLayout | null {
  if (own === "none") return null;
  if (isBaLayout(own)) return own;
  if (!defaults?.onInvoices) return null;
  return isBaLayout(defaults.layout) ? defaults.layout : DEFAULT_BA_LAYOUT;
}

export type PhotoRef = { id: string; kind: string; createdAt: Date | string };
export type PhotoPair = { before: string; after: string };

/**
 * The job's before photos matched to its after photos in the order they were taken: the first before with the first
 * after, and so on. A photo with no partner isn't shown, since half a comparison says nothing.
 */
export function pairPhotos(photos: readonly PhotoRef[]): PhotoPair[] {
  const at = (p: PhotoRef) => new Date(p.createdAt).getTime();
  const sorted = (kind: string) => photos.filter((p) => p.kind === kind).sort((a, b) => at(a) - at(b) || a.id.localeCompare(b.id));
  const before = sorted("photo_before");
  const after = sorted("photo_after");
  return before.slice(0, after.length).map((b, i) => ({ before: b.id, after: after[i].id }));
}

/** Stand-in photos for the previews in settings: a grimy wall, and the same wall cleaned. */
const scene = (clean: boolean) => {
  const wall = clean ? "#e8eef2" : "#a79c8a";
  const trim = clean ? "#ffffff" : "#8d8272";
  const glass = clean ? "#bfe3f2" : "#7c8a8f";
  const grime = clean
    ? ""
    : `<g fill="#3d352b" opacity=".35"><rect x="30" y="120" width="14" height="150" rx="7"/><rect x="118" y="110" width="10" height="170" rx="5"/><rect x="215" y="130" width="16" height="140" rx="8"/><rect x="300" y="105" width="9" height="175" rx="4"/><ellipse cx="170" cy="250" rx="150" ry="26"/></g><g fill="#2f2a22" opacity=".28"><circle cx="80" cy="170" r="9"/><circle cx="250" cy="200" r="12"/><circle cx="330" cy="240" r="8"/></g>`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="${clean ? "#cfe8f6" : "#b9c4c9"}"/><rect y="250" width="400" height="50" fill="${clean ? "#7fae6b" : "#7b8466"}"/><rect x="30" y="70" width="340" height="190" fill="${wall}"/><rect x="30" y="58" width="340" height="16" fill="${trim}"/><rect x="60" y="110" width="70" height="80" fill="${glass}" stroke="${trim}" stroke-width="6"/><rect x="270" y="110" width="70" height="80" fill="${glass}" stroke="${trim}" stroke-width="6"/><rect x="170" y="150" width="60" height="110" fill="${clean ? "#2f5d62" : "#4a4f4a"}" stroke="${trim}" stroke-width="6"/>${grime}</svg>`;
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`;
};
export const SAMPLE_BA = { before: scene(false), after: scene(true) };
