/**
 * Social posts: the networks, what each one allows, and what a post looks like on each. No database code, so the editor,
 * the posting screen and the server all follow the same rules.
 */

export const NETWORKS = [
  { key: "facebook", name: "Facebook", short: "f", color: "#1660c4", max: 5000, link: "text", hint: "Link to your page", home: "https://www.facebook.com/", example: "https://www.facebook.com/yourbusiness" },
  { key: "instagram", name: "Instagram", short: "ig", color: "#a62a78", max: 2200, link: "none", hint: "Link to your profile", home: "https://www.instagram.com/", example: "https://www.instagram.com/yourbusiness" },
  { key: "google", name: "Google Business Profile", short: "G", color: "#b8372c", max: 1500, link: "button", hint: "Link to where you post, usually business.google.com", home: "https://business.google.com/", example: "https://business.google.com/" },
  { key: "nextdoor", name: "Nextdoor", short: "N", color: "#3f7317", max: 5000, link: "text", hint: "Link to your business page", home: "https://nextdoor.com/", example: "https://nextdoor.com/pages/yourbusiness" },
  { key: "linkedin", name: "LinkedIn", short: "in", color: "#0a5a94", max: 3000, link: "text", hint: "Link to your company page", home: "https://www.linkedin.com/", example: "https://www.linkedin.com/company/yourbusiness" },
  { key: "tiktok", name: "TikTok", short: "tt", color: "#27272a", max: 2200, link: "none", hint: "Link to your profile", home: "https://www.tiktok.com/upload", example: "https://www.tiktok.com/@yourbusiness" },
  { key: "x", name: "X", short: "X", color: "#000000", max: 280, link: "text", hint: "Link to your profile", home: "https://x.com/", example: "https://x.com/yourbusiness" },
] as const;

export type Network = (typeof NETWORKS)[number]["key"];
export type NetworkInfo = (typeof NETWORKS)[number];
export const NETWORK_KEYS = NETWORKS.map((n) => n.key) as [Network, ...Network[]];
export const network = (k: Network): NetworkInfo => NETWORKS.find((n) => n.key === k)!;
export const isNetwork = (v: unknown): v is Network => typeof v === "string" && (NETWORK_KEYS as string[]).includes(v);

/** "Facebook, Instagram and X" */
export function namesOf(keys: readonly Network[]) {
  const n = keys.map((k) => network(k).name);
  return n.length < 2 ? (n[0] ?? "") : `${n.slice(0, -1).join(", ")} and ${n.at(-1)}`;
}

export const MAX_PICTURES = 10;
export const BODY_MAX = 5000;

export type Versions = Partial<Record<Network, string>>;
/** Where a post went up, when, who did it, and whether a person or the connected Make or Zapier did. */
export type Posted = Partial<Record<Network, { at: string; by: string | null; how: "hand" | "auto"; url?: string }>>;
export type Problems = Partial<Record<Network, string>>;
/** none = no link, quote = the business's quote form through a link that counts, own = any other address. */
export type LinkKind = "none" | "quote" | "own";

const URL_RE = /https?:\/\/[^\s]+/g;

/** The words for one network: its own version when it has one, otherwise the shared words. */
export const wordsFor = (p: { body: string; versions: Versions }, n: Network) => (p.versions[n]?.trim() ? p.versions[n]! : p.body).trim();

/** What gets pasted: the words, with the link under them where that network makes links in the words tappable. */
export function captionFor(p: { body: string; versions: Versions }, n: Network, link: string | null) {
  const words = wordsFor(p, n);
  if (!link || network(n).link !== "text" || words.includes(link)) return words;
  return words ? `${words}\n\n${link}` : link;
}

/** How long a caption counts as. X counts every link as 23 characters, whatever its length. */
export function lengthOn(n: Network, text: string) {
  return [...(n === "x" ? text.replace(URL_RE, "x".repeat(23)) : text)].length;
}

/** Something still to fill in, like [street name]. */
export const gapsIn = (text: string) => [...new Set(text.match(/\[[^\[\]\n]{1,80}\]/g) ?? [])];

export type Note = { stop: boolean; text: string };

/** What to sort out before a post goes up on a network. `stop` means it can't go up as it is. */
export function notesFor(n: Network, caption: string, pictures: number, link: string | null): Note[] {
  const info = network(n);
  const out: Note[] = [];
  const len = lengthOn(n, caption);
  if (len > info.max) out.push({ stop: true, text: `${(len - info.max).toLocaleString("en-CA")} characters too long. ${info.name} allows ${info.max.toLocaleString("en-CA")}.` });
  const gaps = gapsIn(caption);
  if (gaps.length) out.push({ stop: true, text: `Fill in ${gaps.join(", ")}.` });
  if (!caption && !pictures) out.push({ stop: true, text: "Write something or add a picture." });
  if ((n === "instagram" || n === "tiktok") && !pictures) out.push({ stop: true, text: `${info.name} needs a picture or a video.` });
  if (n === "x" && pictures > 4) out.push({ stop: false, text: "X takes the first 4 pictures." });
  const tags = caption.match(/(^|\s)#[\p{L}\p{N}_]+/gu)?.length ?? 0;
  if (n === "instagram" && tags > 5) out.push({ stop: true, text: `Instagram allows 5 hashtags. This has ${tags}.` });
  if (n === "google" && /(\+?1[\s.-]?)?\(?\d{3}\)?[\s.-]?\d{3}[\s.-]?\d{4}\b/.test(caption)) out.push({ stop: false, text: "Google often takes down posts with a phone number in the words. Use its Call now button instead." });
  if (link && info.link === "none") out.push({ stop: false, text: `Links can't be tapped in ${info.name} captions, so yours is left out. Put it in your bio.` });
  if (link && info.link === "button") out.push({ stop: false, text: "The link goes on Google's button, not in the words." });
  return out;
}

/** Where to go to post. X can start with the words filled in; the others open on the business's own page when it's known. */
export function openUrl(n: Network, pages: Partial<Record<Network, string>>, caption: string) {
  if (n === "x") return `https://x.com/intent/post?text=${encodeURIComponent(caption)}`;
  return pages[n] || network(n).home;
}

export type PostState = "idea" | "planned" | "due" | "posted";
export function stateOf(p: { scheduledAt: Date | string | null; doneAt: Date | string | null }, now = new Date()): PostState {
  if (p.doneAt) return "posted";
  if (!p.scheduledAt) return "idea";
  return new Date(p.scheduledAt) <= now ? "due" : "planned";
}
export const STATE_NAMES: Record<PostState, string> = { idea: "Idea", planned: "Planned", due: "Ready to post", posted: "Posted" };

/** The first line, short enough for a calendar square. */
export function titleOf(p: { body: string; versions?: Versions; pictures?: readonly string[] }) {
  const first = [p.body, ...Object.values(p.versions ?? {})].map((s) => (s ?? "").trim()).find(Boolean)?.split("\n")[0] ?? "";
  if (!first) return p.pictures?.length ? "Picture without words" : "Empty post";
  return first.length > 70 ? `${first.slice(0, 67).trimEnd()}...` : first;
}

export const REPEATS = [
  { weeks: 0, label: "Doesn't repeat" },
  { weeks: 1, label: "Every week" },
  { weeks: 2, label: "Every 2 weeks" },
  { weeks: 4, label: "Every 4 weeks" },
  { weeks: 13, label: "Every 3 months" },
  { weeks: 26, label: "Every 6 months" },
  { weeks: 52, label: "Every year" },
] as const;

export type Starter = { key: string; name: string; about: string; body: string; link: LinkKind; picture: string | null };

/** Ready-made posts for a home service business. Square brackets mark what only the business knows. */
export const STARTERS: Starter[] = [
  { key: "before-after", name: "Before and after", about: "The post people stop for", body: "Same [driveway], same day.\n\nThis one in [neighbourhood] hadn't been cleaned in [years]. It took us [hours].\n\nIf yours looks like the first picture, send us a photo and we'll tell you what it costs.", link: "quote", picture: "A before and after from a job" },
  { key: "meet", name: "Meet someone on the crew", about: "People hire people", body: "This is [name].\n\n[Name] has been with us for [time] and is the one you'll most likely see at your door. Ask about [hobby].", link: "none", picture: "A photo of them at work" },
  { key: "review", name: "Share a review", about: "In the customer's own words", body: "\"[paste the review]\"\n\nThank you, [first name]. This is why we do it.", link: "none", picture: "The finished job" },
  { key: "openings", name: "Openings this week", about: "Fills a quiet day", body: "We have [number] openings left this week: [days].\n\nFirst come, first served. Tap the link and tell us what you need done.", link: "quote", picture: null },
  { key: "tip", name: "A tip they can use", about: "Useful even if they never call", body: "A quick one for [season]:\n\n[Your tip in two sentences.]\n\nDo it now and you won't need to call us later.", link: "none", picture: "Something that shows the tip" },
  { key: "question", name: "The question we get most", about: "Answers it once for everyone", body: "\"[The question customers ask you most]\"\n\n[Your honest answer in a few sentences.]\n\nAnything else you've wondered about? Ask below.", link: "none", picture: null },
  { key: "season", name: "Get ready for the season", about: "Before everyone calls at once", body: "[Season] is close, and the calendar fills up fast.\n\nBook your [service] now and pick the day that suits you.", link: "quote", picture: "A job from last season" },
  { key: "area", name: "Working in your area", about: "Neighbours notice", body: "We're in [neighbourhood] on [day].\n\nIf you're close by and want a price, we can stop in while we're there.", link: "quote", picture: "Your truck or van" },
  { key: "how", name: "What happens on the day", about: "Takes the worry out of booking", body: "What it's like to book us:\n\n1. You send a photo or a few words\n2. We send a price, usually the same day\n3. We text when we're on our way\n4. You look it over before you pay", link: "quote", picture: "The crew arriving" },
  { key: "ask", name: "Ask your followers", about: "Easy to answer, so people do", body: "[Two options, like: Front door, black or navy?]\n\nTell us below.", link: "none", picture: "A picture of both options" },
  { key: "referral", name: "Know someone who needs this?", about: "Word of mouth, written down", body: "Most of our work comes from people telling a neighbour.\n\nIf someone you know needs [service], tag them or send them this. Thank you.", link: "quote", picture: null },
  { key: "thanks", name: "Say thank you", about: "End of a month or a season", body: "That's [number] jobs this [month].\n\nThank you to everyone who trusted us with their home. See you soon, [town].", link: "none", picture: "A favourite job or the whole crew" },
];

/** Only services that hand a post on to the networks. Anything else is refused, so a saved address can't point inside our own network. */
export function hookService(raw: string): "Make" | "Zapier" | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  if (u.protocol !== "https:" || u.port || u.username || u.password || u.pathname.length < 8) return null;
  if (/^hook\.(?:[a-z0-9-]{1,30}\.)?make\.com$/.test(u.hostname)) return "Make";
  if (u.hostname === "hooks.zapier.com" && u.pathname.startsWith("/hooks/catch/")) return "Zapier";
  return null;
}

/** Automatic posting gives up on a post this late: nobody wants "openings today" to go out on Thursday. */
export const AUTO_LATE_HOURS = 6;
