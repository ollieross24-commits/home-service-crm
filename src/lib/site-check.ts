/**
 * What a homeowner runs into on a business's website, worked out from its front page. Only things the page itself
 * proves: anything that can't be told is left out of the count.
 */

export type SitePage = { html: string; url: string; ms: number; header: string | null };
export type CheckKey = "secure" | "index" | "tap" | "phone" | "contact" | "title" | "description" | "place" | "reviews" | "speed" | "year" | "alt" | "details";
export type SiteFacts = { host: string; title: string; description: string; seconds: number; year: number | null; pictures: number; undescribed: number; city: string | null; /** The page builds itself in the browser, so its words can't be read. */ thin: boolean };
/** true = in place, false = worth fixing. What can't be told isn't here. */
export type SiteResults = Partial<Record<CheckKey, boolean>>;
export type SiteCheck = { facts: SiteFacts; results: SiteResults };

type Say = { good: string; bad: string; why: string };
type Checked = { key: CheckKey; say: (f: SiteFacts) => Say };
/** Most important first: that's the order problems are shown in. */
export const CHECKS: Checked[] = [
  { key: "secure", say: () => ({ good: "The connection is secure", bad: "Browsers call the site not secure", why: "The address doesn't use https, so visitors see a warning next to it. Many leave before they read a word." }) },
  { key: "index", say: () => ({ good: "Google is allowed to show the page", bad: "The page asks Google not to show it", why: "A setting on the page tells search engines to leave it out of their results. It's often left on by mistake after a site is built." }) },
  { key: "phone", say: () => ({ good: "It fits a phone screen", bad: "It isn't set up for phones", why: "The page doesn't tell phones to fit it to the screen. People have to pinch and drag to read it." }) },
  { key: "tap", say: () => ({ good: "One tap calls you", bad: "The phone number can't be tapped to call", why: "Someone on a phone has to remember the number and type it in. A number that dials when it's tapped takes that step away." }) },
  { key: "contact", say: () => ({ good: "People can write or book from the page", bad: "There's no clear way to ask for a quote online", why: "We found no form and no link to one. People who look you up at night, or don't like calling, have nowhere to go." }) },
  { key: "title", say: (f) => ({ good: "The title says what the page is about", bad: f.title ? `The title only says "${f.title.slice(0, 60)}"` : "The page has no title", why: "The title is the headline people see on Google. It works best when it names the work and the town." }) },
  { key: "description", say: () => ({ good: "It has a description for Google", bad: "There's no description for Google", why: "Google shows a line or two under the title. Without one, it picks words from the page, and they may not be the ones you'd choose." }) },
  { key: "place", say: (f) => ({ good: `It mentions ${f.city}`, bad: `It doesn't mention ${f.city}`, why: "People search for the work and the town together. The front page should say where you work." }) },
  { key: "reviews", say: () => ({ good: "It shows what customers say", bad: "We found no reviews on the front page", why: "Most people want to know how it went for someone else before they let a stranger into their home." }) },
  { key: "speed", say: (f) => ({ good: "The site answers quickly", bad: `The site took ${f.seconds} seconds to answer`, why: "That's before any picture loads. On a phone with a weak signal it feels a lot longer." }) },
  { key: "details", say: () => ({ good: "Google can read your business details", bad: "Your business details aren't marked for Google", why: "Hours, address and phone number can be written in a form that search engines read directly. Visitors never see it, but Google does." }) },
  { key: "alt", say: (f) => ({ good: "Pictures have descriptions", bad: `${f.undescribed} of ${f.pictures} pictures have no description`, why: "Blind visitors hear the description instead of the picture, and Google reads it too." }) },
  { key: "year", say: (f) => ({ good: "The footer has the right year", bad: `The footer still says ${f.year}`, why: "It makes people wonder if you're still in business." }) },
];

export const tally = (r: SiteResults) => ({ good: Object.values(r).filter((x) => x === true).length, of: Object.values(r).length });
export const lines = (c: SiteCheck, good: boolean) => CHECKS.filter((x) => c.results[x.key] === good).map((x) => ({ key: x.key, ...x.say(c.facts) }));

// ---- Reading the page ----

export type Tag = { name: string; attrs: Record<string, string>; end: boolean };
const RAW = new Set(["script", "style", "noscript", "template", "svg"]);

/** Walks a page once from start to end. Every character is looked at a fixed number of times, however broken the page is. */
export function walk(html: string, onTag: (t: Tag) => void, onText: (s: string) => void, onRaw: (t: Tag, body: string) => void) {
  // Found by pattern, not by lower-casing the page first: a few letters change length when they do that.
  const closing = (name: string, at: number) => {
    const re = new RegExp(`</${name}`, "gi");
    re.lastIndex = at;
    return re.exec(html)?.index ?? -1;
  };
  let i = 0;
  while (i < html.length) {
    const lt = html.indexOf("<", i);
    if (lt < 0) return onText(html.slice(i));
    if (lt > i) onText(html.slice(i, lt));
    if (html.startsWith("<!--", lt)) {
      const e = html.indexOf("-->", lt + 4);
      if (e < 0) return;
      i = e + 3;
      continue;
    }
    if (!/[a-z/!?]/i.test(html[lt + 1] ?? "")) {
      onText("<");
      i = lt + 1;
      continue;
    }
    let j = lt + 1;
    const end = html[j] === "/";
    if (end) j++;
    const from = j;
    while (j < html.length && !/[\s/>]/.test(html[j])) j++;
    const name = html.slice(from, j).toLowerCase();
    const attrs: Record<string, string> = Object.create(null);
    while (j < html.length && html[j] !== ">") {
      if (/[\s/=]/.test(html[j])) {
        j++;
        continue;
      }
      const a = j;
      while (j < html.length && !/[\s=>/]/.test(html[j])) j++;
      const key = html.slice(a, j).toLowerCase();
      while (j < html.length && /\s/.test(html[j])) j++;
      let value = "";
      if (html[j] === "=") {
        j++;
        while (j < html.length && /\s/.test(html[j])) j++;
        const q = html[j];
        if (q === '"' || q === "'") {
          const e = html.indexOf(q, j + 1);
          if (e < 0) return;
          value = html.slice(j + 1, e);
          j = e + 1;
        } else {
          const b = j;
          while (j < html.length && !/[\s>]/.test(html[j])) j++;
          value = html.slice(b, j);
        }
      }
      if (!(key in attrs)) attrs[key] = decode(value.slice(0, 2000));
    }
    i = j + 1;
    const tag = { name, attrs, end };
    if (!end && RAW.has(name) && html[j - 1] !== "/") {
      const e = closing(name, i);
      onRaw(tag, html.slice(i, e < 0 ? html.length : e));
      if (e < 0) return;
      const close = html.indexOf(">", e);
      if (close < 0) return;
      i = close + 1;
    } else onTag(tag);
  }
}

const NAMED: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", copy: "©", ndash: "–", mdash: "—", rsquo: "’", lsquo: "‘", ldquo: "“", rdquo: "”", eacute: "é", reg: "®", trade: "™", middot: "·", bull: "•", hellip: "…" };
export const decode = (s: string) =>
  s.replace(/&(#x[0-9a-f]{1,6}|#\d{1,7}|[a-z]{2,8});/gi, (m, e: string) => {
    if (e[0] !== "#") return NAMED[e.toLowerCase()] ?? m;
    const n = /^#x/i.test(e) ? parseInt(e.slice(2), 16) : Number(e.slice(1));
    return n > 31 && n < 0x110000 && !(n >= 0xd800 && n < 0xe000) ? String.fromCodePoint(n) : " ";
  });
export const tidy = (s: string, max: number) => s.replace(/\p{Cs}/gu, "").replace(/[\s\u0000-\u001f]+/g, " ").trim().slice(0, max).replace(/\p{Cs}$/u, "");

const ASK = /(?<![a-z])(?:quotes?|estimates?|contact|contactez|book|booking|schedule|appointments?|get in touch|get-in-touch|request|message us|soumission|rendez-vous)(?![a-z])/i;
const BOOKERS = /calendly\.com|acuityscheduling|squareup\.com\/appointments|housecallpro|getjobber|jobber\.com|typeform\.com|jotform|forms\.gle|docs\.google\.com\/forms|setmore|leadconnectorhq|msgsndr/i;
const REVIEWS = /testimonial|\breviews?\b|what (?:our )?(?:customers|clients|people) (?:say|are saying)|\b5[ -]stars?\b|five[ -]stars?|\brated \d|★{3}|t[ée]moignage|\bavis\b/i;
const BUSINESS = /"@type"\s*:\s*(?:\[[^\]]{0,300})?"[A-Za-z]{0,40}(?:Business|Contractor|Store|Service|Plumber|Electrician|Locksmith)"/;
/** A title that names no work and no place. */
const EMPTY_TITLE = /^(?:home(?: ?page)?|welcome|index|untitled|my site|website|coming soon|accueil)?$/i;

export function readSite(p: SitePage, city: string | null, now = new Date()): SiteCheck {
  let title = "";
  let inTitle = false;
  let description = "";
  let robots = p.header ?? "";
  let viewport = "";
  let frame = false;
  let tel = false;
  let form = false;
  let asks = false;
  let business = false;
  let fields = 0;
  let text = "";
  let more = "";
  let scripts = 0;
  let pictures = 0;
  let undescribed = 0;
  let link = "";
  walk(
    p.html,
    ({ name, attrs: a, end }) => {
      if (name === "title") inTitle = !end && !title;
      if (end) {
        if (name === "a" || name === "button") link = "";
        if (name === "form") {
          // A search box or a newsletter sign-up isn't a way to ask for work.
          if (fields >= 2) form = true;
          fields = 0;
        }
        return;
      }
      if (name === "meta") {
        const n = (a.name ?? a.property ?? "").toLowerCase();
        if (n === "description" && !description) description = a.content ?? "";
        if (n === "robots" || n === "googlebot") robots += ` ${a.content ?? ""}`;
        if (n === "viewport") viewport = a.content ?? "";
      } else if (name === "a") {
        link = a.href ?? "";
        if (/^\s*tel:/i.test(link)) tel = true;
        if (/^\s*(?:mailto|sms):/i.test(link) || BOOKERS.test(link) || ASK.test(link.slice(0, 300)) || ASK.test(a["aria-label"] ?? "")) asks = true;
      } else if (name === "input" || name === "textarea" || name === "select") {
        if (!/^(?:hidden|submit|button|search|image|reset)$/i.test(a.type ?? "")) fields++;
        if (name === "textarea") fields++;
      } else if (name === "iframe") {
        frame = true;
        if (BOOKERS.test(a.src ?? "") || ASK.test((a.src ?? "").slice(0, 300))) asks = true;
      } else if (name === "img") {
        // Spacers and counters aren't pictures anybody looks at.
        if (a.width === "1" || a.height === "1" || /^(?:presentation|none)$/i.test(a.role ?? "")) return;
        pictures++;
        if (!("alt" in a)) undescribed++;
        if (REVIEWS.test(a.alt ?? "")) more += ` ${a.alt}`;
      } else if (name === "button") {
        link = "button";
        if (ASK.test(a["aria-label"] ?? "")) asks = true;
      }
      if (a.itemtype && /schema\.org\/\w*(?:Business|Contractor|Plumber|Electrician)/i.test(a.itemtype)) business = true;
      if (text.length < 400_000) text += " ";
    },
    (s) => {
      if (inTitle) title += s;
      else {
        if (link && ASK.test(s.slice(0, 200))) asks = true;
        if (text.length < 400_000) text += s;
      }
    },
    ({ name, attrs }, body) => {
      if (name === "script") {
        scripts++;
        if (/ld\+json/i.test(attrs.type ?? "")) {
          const d = body.slice(0, 200_000);
          if (BUSINESS.test(d) || (/"telephone"\s*:/.test(d) && /"address"\s*:/.test(d))) business = true;
        }
        if (BOOKERS.test(attrs.src ?? "")) asks = true;
      }
    },
  );
  title = tidy(decode(title.slice(0, 2000)), 200);
  description = tidy(description, 400);
  const words = tidy(decode(text), 300_000);
  const host = new URL(p.url).hostname.replace(/^www\./, "");
  const thin = words.length < 250 && (scripts > 0 || frame);
  const years = [...words.matchAll(/(?:©|\(c\)|copyright)[^0-9]{0,20}((?:19|20)\d{2})(?:\s?[-–—]\s?((?:19|20)\d{2}))?/gi)].map((m) => Number(m[2] ?? m[1]));
  const year = years.length ? Math.max(...years) : null;
  const seconds = Math.round(p.ms / 100) / 10;
  const place = city?.trim() || null;
  const fold = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  const seen = `${words} ${more}`;

  const results: SiteResults = {
    secure: p.url.startsWith("https:"),
    index: !robots.toLowerCase().split(/[\s,]+/).some((r) => r === "noindex" || r === "none"),
    phone: /width\s*=\s*device-width/i.test(viewport),
    title: !EMPTY_TITLE.test(title) && title.length >= 8 && title.toLowerCase() !== host,
    description: description.length >= 30,
    speed: p.ms < 2000,
    details: business,
  };
  // What the page says can only be judged when its words are in it.
  if (tel || !thin) results.tap = tel;
  if (form || asks || !thin) results.contact = form || asks;
  if (!thin) {
    if (place) results.place = fold(`${title} ${description} ${words}`).includes(fold(place));
    results.reviews = REVIEWS.test(seen);
    if (pictures >= 3) results.alt = undescribed / pictures <= 0.2;
    if (year && year <= now.getUTCFullYear()) results.year = year >= now.getUTCFullYear() - 1;
  }
  return { facts: { host, title, description, seconds, year, pictures, undescribed, city: place, thin }, results };
}


/** The address somebody typed, made whole. Null when it can't be a public website. */
export function siteAddress(raw: string, most = 300): string | null {
  const s = raw.trim();
  if (!s || s.length > most || /[\s<>"'\\]/.test(s)) return null;
  const url = /^https?:\/\//i.test(s) ? s : /^[a-z][a-z0-9+.-]*:/i.test(s) && !/^[a-z0-9.-]+\.[a-z]{2,}:\d+/i.test(s) ? null : `https://${s}`;
  if (!url || !URL.canParse(url)) return null;
  const u = new URL(url);
  if (u.username || u.password || u.port || !/^(?=.{4,253}$)(?:[a-z0-9_-]{1,63}\.)+[a-z][a-z0-9-]{1,62}$/i.test(u.hostname)) return null;
  u.hash = "";
  return u.toString();
}
export const hostOf = (raw: string | null | undefined) => {
  const u = raw ? siteAddress(raw) : null;
  return u ? new URL(u).hostname.replace(/^www\./, "") : null;
};

const PROFILES: [RegExp, string][] = [[/(^|\.)(facebook|fb)\.com$/, "a Facebook page"], [/(^|\.)instagram\.com$/, "an Instagram page"], [/(^|\.)linkedin\.com$/, "a LinkedIn page"], [/(^|\.)yelp\.(com|ca)$/, "a Yelp page"], [/(^|\.)(tiktok|youtube|nextdoor|x|twitter)\.com$/, "a social media page"], [/(^|\.)linktr\.ee$/, "a page of links"], [/(^|\.)(google\.(com|ca)|goo\.gl|g\.page)$/, "a Google page"]];
/** Plenty of small businesses use a profile somewhere as their website. There's nothing of theirs to check there. */
export const profileKind = (url: string): string | null => {
  const host = hostOf(url);
  return host ? PROFILES.find(([re]) => re.test(host))?.[1] ?? null : null;
};
