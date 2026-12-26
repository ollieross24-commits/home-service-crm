/**
 * Finds claims in something the AI wrote that nobody gave it: amounts, promises about time, and the big words small
 * models like to add ("latest technology", "fully insured"). It can only say "this wasn't in what the AI was told",
 * never that it's untrue, so a person gets the last word.
 */

const fold = (s: string) => s.toLowerCase().replace(/[’‘]/g, "'").replace(/[‐-―]/g, "-").replace(/\s+/g, " ");

const NUMBER = "(?:\\d[\\d,.]*|an?|one|two|three|four|five|six|seven|eight|nine|ten|twelve|twenty|thirty|few|couple(?: of)?)";
const PROMISES = [
  new RegExp(`\\b(?:under|within|in less than|less than|in as little as|in just|in)\\s+${NUMBER}\\s+(?:business\\s+)?(?:minute|hour|day|week|month|year)s?\\b`, "g"),
  new RegExp(`\\b(?:over|more than|nearly|almost)\\s+${NUMBER}\\s+(?:years?|decades?|customers?|homes?|jobs?)\\b`, "g"),
  /\b(?:same|next)[- ]day\b/g,
  /\b24\/7\b|\baround the clock\b/g,
];

/** What to look for, and the word that shows it was in the material. */
const CLAIMS: [RegExp, RegExp][] = [
  [/\b(?:latest|newest|cutting[- ]edge|state[- ]of[- ]the[- ]art|advanced|modern) (?:technology|technologies|equipment|tools|techniques|methods|software)\b/g, /latest|newest|cutting.edge|state.of.the.art|advanced|modern/],
  [/\b(?:state[- ]of[- ]the[- ]art|cutting[- ]edge|industry[- ]leading|world[- ]class|top[- ]rated|award[- ]winning|best in (?:town|the \w+)|number one|unmatched|unbeatable)\b/g, /state.of.the.art|cutting.edge|industry.leading|world.class|top.rated|award|best in|number one|unmatched|unbeatable/],
  [/\b(?:fully )?(?:insured|insurance)\b/g, /insur/],
  [/\blicen[sc]ed\b/g, /licen[sc]/],
  [/\bcertified\b/g, /certif/],
  [/\b(?:guarantee[ds]?|warranty|warranties|money[- ]back)\b/g, /guarant|warrant|money.back/],
  [/\b(?:eco[- ]friendly|environmentally friendly|non[- ]toxic|biodegradable|pet[- ]safe|chemical[- ]free)\b/g, /eco|environment|toxic|biodegrad|pet|chemical/],
  [/\b(?:family[- ]owned|locally owned|veteran[- ]owned)\b/g, /family|local|veteran/],
  [/\b(?:free (?:quotes?|estimates?|consultations?|inspections?|assessments?|delivery))\b/g, /free/],
  [/\b(?:discounts?|special offer|limited[- ]time|\d+ ?% off)\b/g, /discount|offer|% off|sale|deal/],
  [/\b(?:expert|professional|experienced|trained) (?:team|crew|technicians?|staff|cleaners?)\b/g, /expert|professional|experienced|trained/],
];

const digits = (s: string) => (s.match(/\d[\d,]*(?:\.\d+)?/g) ?? []).map((n) => n.replace(/,/g, "").replace(/\.0+$/, ""));

/**
 * The parts of `text` that aren't in `material`, as they're written there. Gaps in [brackets] are fine. `ours` is the
 * part of the material the business said itself: a customer asking "are you insured?" doesn't make it so.
 */
export function unsupported(text: string, material: string, ours = material): string[] {
  const t = fold(text.replace(/\[[^\]]*\]/g, " "));
  const m = fold(material);
  const o = fold(ours);
  const known = new Set(digits(m));
  const found: { at: number; words: string }[] = [];
  const add = (at: number, words: string) => {
    if (!found.some((f) => at < f.at + f.words.length && f.at < at + words.length)) found.push({ at, words });
  };
  for (const re of PROMISES) for (const x of t.matchAll(re)) if (!o.includes(x[0])) add(x.index, x[0]);
  for (const [re, source] of CLAIMS) for (const x of t.matchAll(re)) if (!source.test(o)) add(x.index, x[0]);
  for (const x of t.matchAll(/(?:[$€£]\s?)?\d[\d,]*(?:\.\d+)?(?:\s?%|\s?(?:am|pm)\b|:\d\d)?/g)) {
    const n = digits(x[0])[0];
    if (n && !known.has(n)) add(x.index, x[0].trim());
  }
  return [...new Set(found.sort((a, b) => a.at - b.at).map((f) => f.words))].slice(0, 6);
}

/** For the person who gets the draft. */
export const checkWords = (list: string[]) => (list.length ? `Check this before you use it. The AI wasn't told: ${list.map((x) => `"${x}"`).join(", ")}.` : null);
