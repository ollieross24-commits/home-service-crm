/** Where a visitor came from and what they used, in words. Worked out from the link alone, so nothing is stored on them. */

export const DIRECT = "Direct or unknown";
export const OWN = "Your other pages";
export const BLOG = "Your blog";
/** When a page has had more different sources in a day than anyone would read. */
export const OTHERS = "Other links";

/** The first that fits counts, so mail comes before the rest of Google. */
const SITES: [RegExp, string][] = [
  [/^mail\.google\.com$|^com\.google\.android\.gm$/, "Gmail"],
  [/(^|\.)google\.[a-z]{2,3}(\.[a-z]{2})?$|^com\.google\.android\.googlequicksearchbox$/, "Google"],
  [/(^|\.)(facebook\.com|fb\.com|fb\.me|messenger\.com)$|^com\.facebook\./, "Facebook"],
  [/(^|\.)instagram\.com$|^com\.instagram\./, "Instagram"],
  [/(^|\.)bing\.com$/, "Bing"],
  [/(^|\.)duckduckgo\.com$/, "DuckDuckGo"],
  [/(^|\.)yahoo\.com$/, "Yahoo"],
  [/(^|\.)(linkedin\.com|lnkd\.in)$|^com\.linkedin\./, "LinkedIn"],
  [/(^|\.)(youtube\.com|youtu\.be)$/, "YouTube"],
  [/(^|\.)tiktok\.com$/, "TikTok"],
  [/(^|\.)(twitter\.com|x\.com|t\.co)$/, "X"],
  [/(^|\.)nextdoor\.(com|ca)$/, "Nextdoor"],
  [/(^|\.)chatgpt\.com$/, "ChatGPT"],
];
/** What people write in utm_source for the same places. */
const SAID: Record<string, string> = { fb: "Facebook", facebook: "Facebook", meta: "Facebook", ig: "Instagram", instagram: "Instagram", google: "Google", adwords: "Google ads", googleads: "Google ads", bing: "Bing", linkedin: "LinkedIn", youtube: "YouTube", tiktok: "TikTok", twitter: "X", x: "X", nextdoor: "Nextdoor" };
const CLICKS: [string[], string][] = [[["gclid", "gbraid", "wbraid"], "Google ads"], [["msclkid"], "Bing ads"], [["ttclid"], "TikTok"]];

/** A visitor can put anything in a link, so this keeps letters, numbers and plain punctuation, and not many. */
export const cleanSource = (v: unknown): string =>
  typeof v === "string"
    ? v
        .slice(0, 400)
        .replace(/[^\p{L}\p{N}\p{M} .,&'’()+:/_-]/gu, " ")
        .replace(/\s+/g, " ")
        .trim()
        .slice(0, 60)
        .trim()
    : "";

const hostOf = (url: string | null | undefined) => {
  try {
    return url ? new URL(url).hostname.toLowerCase().replace(/^www\./, "") : "";
  } catch {
    return "";
  }
};

/** `referrer` is the page they were on before, and `host` is the address this page is on. */
export function sourceOf(search: URLSearchParams, referrer: string | null | undefined, host: string): string {
  const said = cleanSource(search.get("utm_source"));
  if (said) return SAID[said.toLowerCase()] ?? said[0].toUpperCase() + said.slice(1);
  for (const [keys, name] of CLICKS) if (keys.some((k) => search.get(k))) return name;
  const from = hostOf(referrer);
  const known = SITES.find(([re]) => re.test(from))?.[1];
  if (known) return known;
  // Facebook puts its own mark on every link somebody taps there, and often leaves out where they were.
  if (search.get("fbclid")) return "Facebook";
  if (!from) return DIRECT;
  return from === host.toLowerCase().replace(/:\d+$/, "").replace(/^www\./, "") ? OWN : cleanSource(from) || DIRECT;
}

export const onPhone = (agent: string | null | undefined) => /mobi|iphone|ipod/i.test(agent ?? "");

/** "4.2%", and nothing when there is nothing to divide or more came in than visited, as with a form on another page. */
export const share = (part: number, of: number): string | null => (of > 0 && part <= of ? `${((part / of) * 100).toFixed(part && part / of < 0.1 ? 1 : 0)}%` : null);

export type DeviceCount = { visits: number; filled: number };
/** Only said once there are enough visits on both to mean something. */
export function phoneNote(phone: DeviceCount, computer: DeviceCount): string | null {
  if (phone.visits < 100 || computer.visits < 100 || computer.filled < 5) return null;
  const [p, c] = [phone.filled / phone.visits, computer.filled / computer.visits];
  if (p >= c * 0.6) return null;
  return "People on a phone fill it in far less often. Open the page on your own phone and see where it gets hard.";
}
