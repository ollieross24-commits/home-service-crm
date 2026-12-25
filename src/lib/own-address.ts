import { siteAddress } from "./site-check";

/** What a web address of your own opens by itself, without anything after it. */
export const HOMES = { nothing: "Nothing", page: "A landing page", shop: "Your shop", blog: "Your blog" } as const;
export type Home = keyof typeof HOMES;

/** Only the name out of whatever somebody pasted: "https://Go.Example.com/x" becomes "go.example.com". */
export function cleanHost(raw: string): string | null {
  const url = siteAddress(raw);
  const host = url && new URL(url).hostname;
  // An underscore works in a record, but no browser gets a certificate for it.
  return host && !host.includes("_") ? host : null;
}

/** Whether it's a whole domain (example.com) and not a part of one (go.example.com). Endings of two words, like .co.uk, count as one. */
export function isWholeDomain(host: string): boolean {
  const parts = host.replace(/^www\./, "").split(".");
  return parts.length === 2 || (parts.length === 3 && parts[2].length === 2 && /^(co|com|net|org|gov|ac|on|bc|ab|qc|ns|nb|pe|nl|mb|sk)$/.test(parts[1]));
}

/** Where a landing page is found. On your own address it doesn't need the /l/. */
export const pageAt = (base: string, own: boolean) => (own ? `${base}/` : `${base}/l/`);
