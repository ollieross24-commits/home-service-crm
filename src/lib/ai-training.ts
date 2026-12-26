import type { BusinessKind } from "./industries";
import { decode, siteAddress, tidy, walk } from "./site-check";

/** What the AI asks every business, and how a website is turned into words it can read. */

export type SitePageRead = { url: string; title: string };
export type FollowUp = { key: string; question: string; why: string };
export type Question = {
  key: string;
  question: string;
  /** What the answer is used for. */
  why: string;
  placeholder: string;
  /** Only for the forecast and the assistant. Never part of something that's written to a customer. */
  inside?: boolean;
};

export const ANSWER_MAX = 1500;
export const NOTE_MAX = 500;
/** Longest list of notes kept, so what the AI reads stays small enough to answer quickly. */
export const NOTES_MAX = 80;

const VOICE: Question = { key: "voice", question: "Paste two or three messages you've sent that sound like you.", why: "Drafts copy how you write: how long, how formal, how you sign off.", placeholder: "Hey Sam, it's Ollie. We can fit you in Thursday morning if that still works. Let me know!" };
const NEVER: Question = { key: "never", question: "What should the AI never say or promise?", why: "These become limits it keeps to in everything it writes.", placeholder: "Never give an exact price by text. Don't promise that rust stains come out." };
const YEAR: Question = { key: "next_year", question: "What's changing in the next 12 months?", why: "Hires, price rises, a new truck, months you close. The revenue projection is built on this.", placeholder: "Hiring a second tech in May, 3 houses a day. Raising prices 8% in March. Closed January and February.", inside: true };

/** Only service businesses have the projection on their dashboard. */
const YEAR_ASIDE: Question = { ...YEAR, why: "Ask Squall keeps this in mind when you ask it about the months ahead.", placeholder: "Hiring a second caller in May. Taking July off." };

const SERVICE: Question[] = [
  { key: "services", question: "Which jobs do you take, and which do you turn down?", why: "So it never offers work you don't do.", placeholder: "Windows, gutters and house washing. We don't do roofs steeper than 6/12 or anything over three storeys." },
  { key: "area", question: "Where do you work, and how far will you drive?", why: "People ask this first.", placeholder: "Charlottetown, Stratford and Cornwall. Up to 40 minutes away for jobs over $400." },
  { key: "prices", question: "How do you price a job?", why: "It uses only prices you give it here or in your price book.", placeholder: "By the size of the house. Windows start at $180 for a bungalow, inside and out." },
  { key: "quotes", question: "What do you need from someone before you can quote?", why: "Drafts then ask for the right things in the first reply.", placeholder: "The address, how many storeys, and a photo of the front and back." },
  { key: "booking", question: "How does booking work: how soon, deposits, cancelling, rain?", why: "So a reply gives your real rules instead of a guess.", placeholder: "Usually within two weeks. No deposit. If it rains we move it to the next dry day, no charge." },
  { key: "unhappy", question: "What do you do when a customer isn't happy?", why: "Replies to low ratings offer this and nothing more.", placeholder: "We come back within a week and redo it for free. We don't give refunds before that." },
  { key: "trust", question: "What can you honestly say about your business?", why: "Insurance, years, training, reviews. It won't claim any of it unless you say so here.", placeholder: "Insured for $2 million. Started in 2023. I'm on every job myself." },
  { key: "customers", question: "Who are your best customers, and why do they pick you?", why: "Posts and replies then speak to those people.", placeholder: "Homeowners over 50 near the water. They like that we show up when we said we would." },
  VOICE,
  NEVER,
  { key: "normal_month", question: "How many jobs do you do in a normal month, and what's one worth?", why: "The projection starts here until you have three months of finished jobs in Squall.", placeholder: "About 25 jobs in summer, 5 in winter. The average is $320.", inside: true },
  YEAR,
];

const VENDING: Question[] = [
  { key: "services", question: "What machines do you run, and what's in them?", why: "So it describes your business the way it is.", placeholder: "Six snack and drink machines, and two phone charger kiosks." },
  { key: "area", question: "What kind of places do you want machines in, and where?", why: "For messages to new hosts.", placeholder: "Gyms, garages and offices with 40 or more people, within an hour of Charlottetown." },
  { key: "prices", question: "What do you offer a host?", why: "It never makes up a commission.", placeholder: "10% of sales, paid monthly. We stock, clean and repair it." },
  { key: "unhappy", question: "What happens when a machine takes someone's money?", why: "Replies then offer what you really do.", placeholder: "We send the money back by e-transfer the same day." },
  { key: "trust", question: "What can you honestly say about your business?", why: "It won't claim anything you don't say here.", placeholder: "Running machines since 2024. Card readers on every one." },
  VOICE,
  NEVER,
  YEAR_ASIDE,
];

const AGENCY: Question[] = [
  { key: "services", question: "What do you sell, in one or two sentences?", why: "Every message to a prospect builds on this.", placeholder: "Websites and follow-up systems for home service businesses that miss calls while they're on a job." },
  { key: "customers", question: "Who is it for, and who isn't it for?", why: "Drafts then speak to the right owner.", placeholder: "Owners with 1 to 10 people. Not for franchises." },
  { key: "prices", question: "What does it cost, and what may be said about price?", why: "It uses only prices you give it here.", placeholder: "$1,500 to set up and $297 a month. Only say it if they ask." },
  { key: "results", question: "What results can you prove?", why: "It won't claim any result that isn't here.", placeholder: "One client went from 4 to 11 booked jobs a week in two months. He said I can use his name." },
  { key: "objections", question: "What do people say when they turn you down, and what do you answer?", why: "Used in replies and before calls.", placeholder: "\"I get all my work from word of mouth.\" I ask what happens to the calls they miss." },
  { key: "next_step", question: "What should a prospect do next?", why: "Every message ends with one easy step.", placeholder: "Book a 15 minute call. No slides, I show them their own website." },
  VOICE,
  NEVER,
  YEAR_ASIDE,
];

export const questionsFor = (kind: BusinessKind): Question[] => (kind === "agency" ? AGENCY : kind === "vending" ? VENDING : SERVICE);
/** Every question ever asked, for the words behind a saved answer. */
export const isInside = (key: string | null) => !!key && [...SERVICE, ...VENDING, ...AGENCY].some((q) => q.key === key && q.inside);

// ---- Reading a website ----

const BREAKS = new Set(["p", "div", "li", "br", "h1", "h2", "h3", "h4", "h5", "h6", "tr", "section", "article", "header", "footer", "nav", "ul", "ol", "table", "summary", "details", "blockquote", "dt", "dd", "main", "aside", "form", "button", "label", "option"]);
const FILE = /\.(?:pdf|jpe?g|png|gif|webp|svg|ico|css|js|zip|mp4|mov|docx?|xlsx?|xml|json|txt)$/i;

export type ReadPage = { url: string; title: string; text: string; links: string[] };

/** The words on a page, one line per block, and the other pages of the same site it links to. */
export function readPage(html: string, url: string): ReadPage {
  let title = "";
  let inTitle = false;
  let description = "";
  let text = "";
  const links = new Set<string>();
  const host = new URL(url).hostname.replace(/^www\./, "");
  walk(
    html,
    ({ name, attrs, end }) => {
      if (name === "title") inTitle = !end && !title;
      if (BREAKS.has(name)) text += "\n";
      else text += " ";
      if (end) return;
      if (name === "meta" && /^(?:og:)?description$/i.test(attrs.name ?? attrs.property ?? "") && !description) description = attrs.content ?? "";
      if (name === "a" && attrs.href && links.size < 200 && URL.canParse(attrs.href, url)) {
        const to = siteAddress(new URL(attrs.href, url).toString());
        if (to && new URL(to).hostname.replace(/^www\./, "") === host && !FILE.test(new URL(to).pathname)) links.add(to);
      }
    },
    (s) => {
      if (inTitle) title += s;
      else if (text.length < 300_000) text += s;
    },
    () => {},
  );
  const lines = decode(text).split("\n").map((l) => tidy(l, 1000)).filter(Boolean);
  const about = tidy(decode(description), 400);
  return { url, title: tidy(decode(title), 200), text: [about, ...lines].filter(Boolean).join("\n"), links: [...links] };
}

const WANTED: [RegExp, number][] = [
  [/pric|rates?\b|cost|packages?|plans?\b/i, 10],
  [/faq|questions/i, 9],
  [/service|what-we-do/i, 8],
  [/about|our-story|team/i, 7],
  [/area|location|where/i, 6],
  [/guarantee|warranty|polic|terms|cancel/i, 6],
  [/book|quote|estimate|how-it-works|process/i, 4],
  [/review|testimonial/i, 3],
  [/contact/i, 2],
];

/** The pages that say the most about a business, best first. */
export function pickPages(links: string[], from: string, most: number): string[] {
  const key = (u: string) => {
    const x = new URL(u);
    return x.pathname.replace(/\/+$/, "").toLowerCase();
  };
  const seen = new Set([key(from), "", "/index.html", "/home"]);
  const scored: { url: string; score: number; depth: number }[] = [];
  for (const url of links) {
    const k = key(url);
    if (seen.has(k) || /privacy|login|cart|checkout|wp-|\/tag\/|\/category\/|\/blog\/.+/.test(k)) continue;
    seen.add(k);
    const score = WANTED.reduce((n, [re, v]) => Math.max(n, re.test(k) ? v : 0), 0);
    scored.push({ url, score, depth: k.split("/").length });
  }
  return scored.sort((a, b) => b.score - a.score || a.depth - b.depth).slice(0, most).map((x) => x.url);
}

/** The pages' words together, without the menus and footers that repeat on every page. */
export function siteWords(pages: ReadPage[], perPage = 6000, most = 22_000): string {
  const said = new Set<string>();
  let out = "";
  for (const p of pages) {
    const lines = p.text.split("\n").filter((l) => {
      const k = l.toLowerCase();
      if (said.has(k)) return false;
      said.add(k);
      return true;
    });
    const words = lines.join("\n").slice(0, perPage);
    if (words) out += `\n\nPage: ${new URL(p.url).pathname}${p.title ? ` (${p.title})` : ""}\n${words}`;
    if (out.length > most) break;
  }
  return out.trim().slice(0, most);
}

export type SiteFact = { topic: string; fact: string; page: string | null };

const plain = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
const STOP = new Set("the a an and or of to in on for with is are we our you your they their it at by from as be can will this that who has have do does not".split(" "));

/**
 * Keeps only facts the page really says: every number has to be on it, and most of the words that carry meaning too.
 */
export function onThePage(fact: string, words: string): boolean {
  const page = ` ${plain(words)} `;
  const nums = plain(fact).match(/\d+/g) ?? [];
  if (nums.some((n) => !new RegExp(`(?<!\\d)${n}(?!\\d)`).test(page))) return false;
  const said = plain(fact).split(" ").filter((w) => w.length > 2 && !STOP.has(w));
  if (!said.length) return false;
  const hit = said.filter((w) => page.includes(` ${w.slice(0, Math.max(4, w.length - 2))}`)).length;
  return hit / said.length >= 0.6;
}

/** The first JSON object in what a model wrote, whatever it put around it. */
export function jsonIn(s: string): unknown {
  const from = s.indexOf("{");
  const to = s.lastIndexOf("}");
  if (from < 0 || to <= from) return null;
  try {
    return JSON.parse(s.slice(from, to + 1));
  } catch {
    return null;
  }
}
