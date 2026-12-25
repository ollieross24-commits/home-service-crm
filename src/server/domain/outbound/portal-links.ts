import "server-only";
import { appUrl } from "@/lib/app-url";
import { longId, signId } from "@/server/security/signed";
import type { Prospect } from "./gate";

// On its own, because messages and the client page both need it and also need each other.

export const portalPurpose = (key: number) => `client:${key}`;
export const portalPath = (p: Pick<Prospect, "id" | "portalKey">) => `/client/${signId(portalPurpose(p.portalKey), p.id)}`;
export const portalUrl = (p: Pick<Prospect, "id" | "portalKey">) => `${appUrl()}${portalPath(p)}`;

const LINK = /\/client\/([\w-]{22})\.[\w-]{32}/g;
/** Part of every link to this one's page, whichever key it was made with. */
export const portalMark = (prospectId: string) => signId("", prospectId).split(".")[0];

export const PAGE_OFF = "Their client page is turned off";

/**
 * Why words with a link to a client page or their proposal in them can't go to this address, or null when they can. Whoever has the link
 * sees proposals, payments and files, so it only goes to an address that somebody on the team stands behind.
 */
export function portalStop(p: Pick<Prospect, "id" | "portalOff" | "unchecked">, channel: "email" | "sms", words: string): string | null {
  const links = [...words.matchAll(LINK)].map((m) => longId(m[1]));
  const page = links.length > 0 || /\{\{\s*portal_link\s*\}\}/i.test(words);
  // The newest proposal goes in by itself, so nobody looked at who gets it.
  if (!page && !/\{\{\s*proposal_link\s*\}\}/i.test(words)) return null;
  if (links.some((id) => id !== p.id)) return "It has a link to somebody else's client page";
  if (page && p.portalOff) return PAGE_OFF;
  if (p.unchecked.includes(channel === "email" ? "email" : "phone")) return `Somebody typed this ${channel === "email" ? "email address" : "phone number"} into a public page, and nobody has said it's theirs yet`;
  return null;
}
