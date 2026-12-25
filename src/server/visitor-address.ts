import "server-only";
import { headers } from "next/headers";
import { appUrl } from "@/lib/app-url";
import { hostAsked, isSquallHost, siteAtSoon, urlOn } from "./own-address";

/** The address a visitor is on: an agency's own one, or Squall's. Their cart lives in the browser, per address, so the payment page has to send them back to the same one. */
export async function visitorBase(): Promise<string> {
  const host = hostAsked(await headers());
  // Only a name that somebody connected counts, never just what the request says.
  return !isSquallHost(host) && (await siteAtSoon(host))?.open ? urlOn(host) : appUrl();
}
