import { z } from "zod";
import { fillSaved, savedIn, type Saved } from "./saved-details";

/** Landing pages and forms for outbound. A form is a page that is only its form. Shared by the editor and the public page. */

// ---- The form ----

export const FIELD_KINDS = ["name", "company", "email", "phone", "website", "city", "text", "long", "choice", "checks", "file"] as const;
export type FieldKind = (typeof FIELD_KINDS)[number];
/** The first six go on the prospect's own record. The rest are kept as answers, or saved in one of your own fields. */
export const KIND_INFO: Record<FieldKind, { label: string; name: string }> = {
  name: { label: "Name", name: "Your name" },
  company: { label: "Business name", name: "Business name" },
  email: { label: "Email", name: "Email" },
  phone: { label: "Phone", name: "Phone" },
  website: { label: "Website", name: "Website" },
  city: { label: "City", name: "City" },
  text: { label: "Short answer", name: "" },
  long: { label: "Long answer", name: "" },
  choice: { label: "Pick one", name: "" },
  checks: { label: "Pick any", name: "" },
  file: { label: "Photos or files", name: "" },
};
export const RECORD_KINDS: readonly FieldKind[] = ["name", "company", "email", "phone", "website", "city"];
/** How many files one question takes. */
export const MOST_FILES = 5;
export const hasOptions = (k: FieldKind) => k === "choice" || k === "checks";

const id = z.string().regex(/^[a-z0-9]{4,12}$/);
const line = (max: number) => z.string().trim().max(max);
export const fieldInput = z.object({ id, kind: z.enum(FIELD_KINDS), label: line(200), required: z.boolean(), options: z.array(line(100)).max(30).default([]), saveTo: z.string().regex(/^[a-z0-9_]{0,40}$/).default(""),
  /** Asked only when an earlier "pick" question was answered with one of these. */
  showIf: z.object({ id, is: z.array(line(100)).max(30) }).nullish(),
  /** What each choice adds to somebody's score, in the order of `options`. */
  points: z.array(z.number().int().min(-1000).max(1000)).max(30).optional(),
  /** Starts a new step of the form. */
  step: z.boolean().optional() });
export type PageField = z.infer<typeof fieldInput>;
export const newField = (kind: FieldKind, rid: string): PageField => ({ id: rid, kind, label: KIND_INFO[kind].name, required: kind === "email" || kind === "name", options: hasOptions(kind) ? ["", ""] : [], saveTo: "" });

const httpsUrl = line(500).refine((v) => !v || /^https:\/\/[^\s"'<>]+$/i.test(v), "Use a full address starting with https://");
/** One outcome of a quiz. The first in the list is for everybody below the second, so its own `from` isn't used. */
export const resultInput = z.object({ id, from: z.number().int().min(-10_000).max(10_000), title: line(120), body: line(2000),
  /** A button under the words, and where it goes. */
  to: z.enum(["", "book", "page", "url"]), toId: z.union([z.uuid(), z.literal("")]), url: httpsUrl, button: line(40),
  tag: line(40) });
export type QuizResult = z.infer<typeof resultInput>;
export const MOST_RESULTS = 8;
export const newResult = (rid: string, over: Partial<QuizResult> = {}): QuizResult => ({ id: rid, from: 0, title: "", body: "", to: "", toId: "", url: "", button: "", tag: "", ...over });

export const formInput = z.object({
  fields: z.array(fieldInput).max(20, "Use up to 20 questions"),
  button: line(40),
  /** Shown beside an unticked box. Ticking it is a clear yes to emails and texts. */
  consent: line(400),
  after: z.enum(["thanks", "page", "book", "url", "report", "result"]),
  thanksTitle: line(120),
  thanksBody: line(1000),
  nextPageId: z.union([z.uuid(), z.literal("")]),
  bookingId: z.union([z.uuid(), z.literal("")]),
  url: httpsUrl,
  /** Only people with at least this many points go on to the next place. The rest see the thank-you. */
  minPoints: z.number().int().min(-10_000).max(10_000).nullish(),
  /** What a quiz can end with, from the fewest points to the most. */
  results: z.array(resultInput).max(MOST_RESULTS, `Use up to ${MOST_RESULTS} results`).optional(),
  /** Whether somebody sees how many points they got. */
  showPoints: z.boolean().optional(),
  /** One of your own fields that keeps the name of the result. */
  resultTo: z.string().regex(/^[a-z0-9_]{0,40}$/).optional(),
});
export type PageForm = z.infer<typeof formInput>;

export type Answers = Record<string, string | string[] | undefined>;
/**
 * The questions somebody is asked, given their answers so far. Same rules in the browser and on the server. A question
 * that hangs on one they weren't asked isn't asked either.
 */
export function askedFields(fields: PageField[], answers: Answers): PageField[] {
  const asked: PageField[] = [];
  for (const f of fields) {
    if (f.showIf && fields.some((x) => x.id === f.showIf!.id)) {
      const on = asked.find((x) => x.id === f.showIf!.id);
      const said = on ? [answers[on.id] ?? []].flat() : [];
      if (!said.some((x) => f.showIf!.is.some((o) => o.trim() === x.trim()))) continue;
    }
    asked.push(f);
  }
  return asked;
}
export const givesPoints = (f: PageField) => hasOptions(f.kind) && !!f.points?.some((n) => n);
/** What somebody's answers add up to, or null when no answer on this form gives points. */
export function pointsFor(fields: PageField[], answers: Answers): number | null {
  if (!fields.some(givesPoints)) return null;
  return askedFields(fields, answers)
    .filter(givesPoints)
    .flatMap((f) => [...new Set([answers[f.id] ?? []].flat())].map((a) => f.points![f.options.indexOf(a.trim())] ?? 0))
    .reduce((n, p) => n + p, 0);
}
/** The least and the most this form can give. */
export function pointsRange(fields: PageField[]): [number, number] {
  const all = fields.filter(givesPoints).map((f) => {
    const n = f.options.map((_, i) => f.points![i] ?? 0);
    const sum = (keep: (x: number) => boolean) => n.filter(keep).reduce((a, b) => a + b, 0);
    return f.kind === "checks" ? [sum((x) => x < 0), sum((x) => x > 0)] : [Math.min(...n), Math.max(...n)];
  });
  return [all.reduce((n, a) => n + a[0], 0), all.reduce((n, a) => n + a[1], 0)];
}
/** The result that goes with this many points. */
export const resultFor = (results: QuizResult[], points: number): QuizResult | null => results.reduce<QuizResult | null>((at, r, i) => (i === 0 || points >= r.from ? r : at), null);
/** Who gets a result, like "10 to 24 points". */
export function resultRange(results: QuizResult[], i: number): string {
  const n = (x: number) => `${x} ${Math.abs(x) === 1 ? "point" : "points"}`;
  const [from, next] = [results[i].from, results[i + 1]?.from];
  if (i === 0) return next === undefined ? "Everybody" : `Less than ${n(next)}`;
  return next === undefined ? `${n(from)} or more` : next - 1 <= from ? n(from) : `${from} to ${n(next - 1)}`;
}
/** What somebody sees at the end of a quiz. */
export type ShownResult = { title: string; body: string; points: { got: number; most: number } | null; button: { label: string; go: string } | null };
/** The points as they're shown: never below zero, and against the most this person could have got. */
export function shownPoints(fields: PageField[], answers: Answers): ShownResult["points"] {
  const most = pointsRange(askedFields(fields, answers))[1];
  return most > 0 ? { got: Math.max(0, pointsFor(fields, answers) ?? 0), most } : null;
}
export const sendsOn = (form: PageForm) => form.after === "book" || form.after === "page" || form.after === "url";

/** The form cut into its steps. */
export function stepsOf(fields: PageField[]): PageField[][] {
  const out: PageField[][] = [];
  for (const f of fields) if (f.step || !out.length) out.push([f]); else out[out.length - 1].push(f);
  return out;
}

/** What's wrong with one answer, or null. Same rules in the browser and on the server. */
export function answerProblem(f: PageField, raw: string | string[] | undefined): string | null {
  if (f.kind === "file") {
    const n = Array.isArray(raw) ? raw.length : 0;
    return n > MOST_FILES ? `Add up to ${MOST_FILES} files` : !n && f.required ? "Add a file" : null;
  }
  const v = Array.isArray(raw) ? raw.join(", ").trim() : (raw ?? "").trim();
  if (!v) return f.required ? (hasOptions(f.kind) ? "Pick one" : `Enter ${f.kind === "name" ? "your name" : f.kind === "email" ? "your email address" : f.kind === "phone" ? "your phone number" : "an answer"}`) : null;
  if (f.kind === "email") return z.email().max(200).safeParse(v).success ? null : "Enter a full email address, like name@business.com";
  if (f.kind === "phone") return v.replace(/\D/g, "").length >= 10 ? null : "Enter a 10-digit phone number";
  if (f.kind === "choice") return f.options.includes(v) ? null : "Pick one of the choices";
  if (f.kind === "checks") return (Array.isArray(raw) ? raw : [v]).every((x) => f.options.includes(x)) ? null : "Pick from the choices";
  return v.length <= (f.kind === "long" ? 4000 : 300) ? null : "That's too long";
}

// ---- The page ----

export const BLOCK_TYPES = ["hero", "text", "points", "steps", "quote", "faq", "image", "video", "form", "booking", "buy", "countdown", "button"] as const;
export type BlockType = (typeof BLOCK_TYPES)[number];
export const BLOCK_INFO: Record<BlockType, string> = { hero: "Opening", text: "Text", points: "What they get", steps: "How it works", quote: "Quote", faq: "Questions", image: "Picture", video: "Video", form: "Form", booking: "Pick a time", buy: "Buy", countdown: "Countdown", button: "Button" };

const items = z.array(z.object({ title: line(160), body: line(600) })).max(12);
const image = z.union([z.uuid(), z.literal("")]);
export const blockInput = z.discriminatedUnion("type", [
  z.object({ id, type: z.literal("hero"), heading: line(160), sub: line(500), button: line(40), side: z.enum(["form", "image", "none"]), image, alt: line(200) }),
  z.object({ id, type: z.literal("text"), heading: line(160), body: line(5000) }),
  z.object({ id, type: z.literal("points"), heading: line(160), items }),
  z.object({ id, type: z.literal("steps"), heading: line(160), items }),
  z.object({ id, type: z.literal("quote"), body: line(800), name: line(100), role: line(120) }),
  z.object({ id, type: z.literal("faq"), heading: line(160), items }),
  z.object({ id, type: z.literal("image"), image, alt: line(200), caption: line(200) }),
  z.object({ id, type: z.literal("video"), url: line(300).refine((v) => !v || !!videoEmbed(v), "Paste a YouTube or Vimeo link"), title: line(160) }),
  z.object({ id, type: z.literal("form"), heading: line(160), body: line(500) }),
  z.object({ id, type: z.literal("booking"), heading: line(160), bookingId: z.union([z.uuid(), z.literal("")]) }),
  z.object({ id, type: z.literal("buy"), heading: line(160), body: line(500), productId: z.union([z.uuid(), z.literal("")]) }),
  /** One moment that's the same for everybody, so what it says about the deadline is true. */
  z.object({ id, type: z.literal("countdown"), heading: line(160), until: z.union([z.iso.datetime(), z.literal("")]), done: line(300) }),
  z.object({ id, type: z.literal("button"), label: line(40), url: httpsUrl }),
]);
export type Block = z.infer<typeof blockInput>;
export function newBlock(type: BlockType, rid: string): Block {
  const pair = [{ title: "", body: "" }, { title: "", body: "" }, { title: "", body: "" }];
  const make: Record<BlockType, object> = {
    hero: { heading: "", sub: "", button: "", side: "form", image: "", alt: "" }, text: { heading: "", body: "" }, points: { heading: "", items: pair }, steps: { heading: "", items: pair }, quote: { body: "", name: "", role: "" }, faq: { heading: "", items: pair },
    image: { image: "", alt: "", caption: "" }, video: { url: "", title: "" }, form: { heading: "", body: "" }, booking: { heading: "", bookingId: "" }, buy: { heading: "", body: "", productId: "" }, countdown: { heading: "", until: "", done: "" }, button: { label: "", url: "" },
  };
  return { id: rid, type, ...make[type] } as Block;
}
/** Everything on a page that isn't words. */
const NOT_WORDS = new Set(["id", "type", "side", "image", "url", "bookingId", "productId", "until"]);
/** Swaps a countdown that's over for its closing words, or leaves it out, so nobody sees an old deadline flash by first. */
export const overCountdowns = (blocks: Block[], at = Date.now()): Block[] =>
  blocks.flatMap((b) => (b.type !== "countdown" || !b.until || new Date(b.until).getTime() > at ? [b] : b.done ? [{ id: b.id, type: "text" as const, heading: "", body: b.done }] : []));
/** A page's sections with the saved details filled in. */
export function fillBlocks(blocks: Block[], saved: Saved): Block[] {
  const fill = (v: unknown, k = ""): unknown => (typeof v === "string" ? (NOT_WORDS.has(k) ? v : fillSaved(v, saved)) : Array.isArray(v) ? v.map((x) => fill(x)) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([key, x]) => [key, fill(x, key)])) : v);
  return blocks.map((b) => fill(b) as Block);
}
export const showsForm = (blocks: Block[]) => blocks.some((b) => b.type === "form" || (b.type === "hero" && b.side === "form"));

/** The player address for a YouTube or Vimeo link, and nothing else. */
export function videoEmbed(raw: string): string | null {
  try {
    const u = new URL(raw);
    if (u.protocol !== "https:") return null;
    const host = u.hostname.replace(/^(www|m)\./, "");
    const yt = host === "youtu.be" ? u.pathname.slice(1) : host === "youtube.com" ? (u.searchParams.get("v") ?? /^\/(?:shorts|embed|live)\/([\w-]+)/.exec(u.pathname)?.[1]) : null;
    if (yt && /^[\w-]{6,20}$/.test(yt)) return `https://www.youtube-nocookie.com/embed/${yt}`;
    const vm = host === "vimeo.com" ? /^\/(\d{5,12})/.exec(u.pathname)?.[1] : null;
    return vm ? `https://player.vimeo.com/video/${vm}?dnt=1` : null;
  } catch {
    return null;
  }
}

// ---- How it looks ----

export const LOOKS = { light: "White", dark: "Dark", color: "Your color on top" } as const;
export const TYPES = { plain: "Plain", sign: "Shop sign", slab: "Slab" } as const;
export const styleInput = z.object({ look: z.enum(["light", "dark", "color"]), type: z.enum(["plain", "sign", "slab"]), accent: z.string().regex(/^#[0-9a-f]{6}$/i, "Pick a color") });
export type PageStyle = z.infer<typeof styleInput>;
export const DEFAULT_STYLE: PageStyle = { look: "light", type: "sign", accent: "#0f5e6b" };

const LIGHT = { "--background": "#ffffff", "--surface": "#ffffff", "--surface-2": "#f4f5f6", "--foreground": "#15191e", "--muted-foreground": "#50585f", "--border": "#e1e4e7", "--border-strong": "#bfc5ca", "--danger": "#b3261e", "--danger-soft": "#fdeceb", colorScheme: "light" };
const DARK = { "--background": "#14181b", "--surface": "#1b2024", "--surface-2": "#20262a", "--foreground": "#f1f3f4", "--muted-foreground": "#b1b9bf", "--border": "#30373c", "--border-strong": "#4b545a", "--danger": "#ff9a90", "--danger-soft": "#40211f", colorScheme: "dark" };

const channel = (hex: string, i: number) => parseInt(hex.slice(1 + i * 2, 3 + i * 2), 16);
const luminance = (hex: string) => [0, 1, 2].map((i) => channel(hex, i) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4)).reduce((s, c, i) => s + c * [0.2126, 0.7152, 0.0722][i], 0);
export const contrast = (a: string, b: string) => {
  const [x, y] = [luminance(a), luminance(b)].sort((m, n) => n - m);
  return (x + 0.05) / (y + 0.05);
};
/** The brand color, nudged toward black or white until it can be read as text on the page. */
export function readableOn(hex: string, bg: string, want = 4.5): string {
  const to = luminance(bg) > 0.4 ? 0 : 255;
  let c = hex;
  for (let t = 0.1; contrast(c, bg) < want && t <= 1; t += 0.1) c = `#${[0, 1, 2].map((i) => Math.round(channel(hex, i) + (to - channel(hex, i)) * t).toString(16).padStart(2, "0")).join("")}`;
  return c;
}

/** Black or white, whichever reads better. One of the two always passes on any color. */
export const textOn = (hex: string) => (contrast("#ffffff", hex) >= contrast("#000000", hex) ? "#ffffff" : "#000000");

/** Color tokens for a page, set on its wrapper so the visitor's own dark mode doesn't change your design. */
export function pageTokens(s: PageStyle): Record<string, string> {
  const base = s.look === "dark" ? DARK : LIGHT;
  const bg = base["--background"];
  // A button must stand out from the page, so a near-white brand color on a white page is darkened.
  const fill = readableOn(s.accent, bg, 3);
  const ink = readableOn(s.accent, bg);
  return { ...base, "--primary": fill, "--primary-hover": fill, "--primary-foreground": textOn(fill), "--primary-soft": base["--surface-2"], "--primary-soft-foreground": base["--foreground"], "--ring": ink, "--page-ink": ink, "--page-accent": s.accent, "--page-on-accent": textOn(s.accent) };
}

// ---- Checking and starting points ----

/** The results a form really ends with. Ones written before somebody chose another ending don't count. */
export const resultsOf = (form: PageForm): QuizResult[] => (form.after === "result" ? form.results ?? [] : []);
export type PageDraft = { kind: "page" | "form"; blocks: Block[]; form: PageForm };
/** What stops a page from going live, in plain words. `saved` are the keys of the saved details there are. */
export function pageProblem(p: PageDraft, saved?: string[]): string | null {
  const form = p.kind === "form" || showsForm(p.blocks);
  if (saved) {
    const gone = savedIn(JSON.stringify([p.kind === "page" ? p.blocks : [], p.form.button, p.form.thanksTitle, p.form.thanksBody, resultsOf(p.form).map((r) => [r.title, r.body, r.button])])).find((k) => !saved.includes(k));
    if (gone) return `There's no saved detail called ${gone}. Take {{saved.${gone}}} out`;
  }
  // What somebody agreed to, and what they answered, must stay what it said on that day.
  if (savedIn(JSON.stringify([p.form.consent, p.form.fields.map((f) => [f.label, f.options])])).length) return "Saved details don't work in questions or in the permission line. Write the words there";
  if (p.kind === "page") {
    if (!p.blocks.length) return "Add something to the page";
    for (const b of p.blocks) {
      const what = BLOCK_INFO[b.type];
      if (b.type === "hero" && !b.heading) return `${what}: write a headline`;
      if (b.type === "hero" && b.side === "image" && !b.image) return `${what}: add the picture`;
      if (b.type === "text" && !b.body) return `${what}: write something or remove it`;
      if ((b.type === "points" || b.type === "steps" || b.type === "faq") && !b.items.some((i) => i.title)) return `${what}: fill in at least one line`;
      if (b.type === "quote" && (!b.body || !b.name)) return `${what}: add the words and who said them`;
      if (b.type === "image" && !b.image) return `${what}: add the picture`;
      if (b.type === "video" && !b.url) return `${what}: paste the link`;
      if (b.type === "booking" && !b.bookingId) return `${what}: choose a booking page`;
      if (b.type === "buy" && !b.productId) return `${what}: choose what you're selling`;
      if (b.type === "countdown" && !b.until) return `${what}: choose when it ends`;
      if (b.type === "button" && (!b.label || !b.url)) return `${what}: add the words and the address`;
    }
  }
  if (!form) return null;
  if (!p.form.fields.some((f) => f.kind === "email" || f.kind === "phone")) return "The form needs an email or phone question, so you can answer them";
  if (!p.form.fields.some((f) => (f.kind === "email" || f.kind === "phone") && f.required && !f.showIf)) return p.form.fields.some((f) => (f.kind === "email" || f.kind === "phone") && f.required) ? "Ask everyone for an email or phone, not only some people" : "Make the email or phone question required";
  const bad = p.form.fields.find((f) => !f.label || (hasOptions(f.kind) && f.options.filter(Boolean).length < 2));
  if (bad) return bad.label ? `"${bad.label}" needs at least two choices` : "One of the form questions has no words";
  for (const [i, f] of p.form.fields.entries()) {
    if (!f.showIf) continue;
    const on = p.form.fields.slice(0, i).find((x) => x.id === f.showIf!.id && hasOptions(x.kind));
    if (!on) return `"${f.label}" depends on a question that comes later or is gone`;
    if (!f.showIf.is.some((x) => x && on.options.includes(x))) return `Choose which answers to "${on.label}" lead to "${f.label}"`;
  }
  for (const k of RECORD_KINDS) if (p.form.fields.filter((f) => f.kind === k).length > 1) return `Ask for ${KIND_INFO[k].label.toLowerCase()} only once`;
  if (p.form.after === "page" && !p.form.nextPageId) return "Choose the page they go to after the form";
  if (p.form.after === "book" && !p.form.bookingId) return "Choose the booking page they go to after the form";
  if (p.form.after === "url" && !p.form.url) return "Add the address they go to after the form";
  if (sendsOn(p.form) && p.form.minPoints != null && !p.form.fields.some(givesPoints)) return "Give some answers points, or let everybody go on after the form";
  if (p.form.after === "result") {
    const all = p.form.results ?? [];
    if (all.length < 2) return "Write at least two results";
    if (!p.form.fields.some(givesPoints)) return "Give some answers points, so there's a result to work out";
    const [least, most] = pointsRange(p.form.fields);
    for (const [i, r] of all.entries()) {
      if (!r.title) return `Result ${i + 1} needs a title`;
      if (i > 1 && r.from <= all[i - 1].from) return `"${r.title}" has to start at more points than "${all[i - 1].title}"`;
      if (i > 0 && r.from > most) return `Nobody can get "${r.title}". It starts at ${r.from} points and the form gives ${most} at most`;
      if (i === 1 && r.from <= least) return `Nobody can get "${all[0].title}". Everybody has at least ${least} points`;
      if (r.to && !r.button) return `"${r.title}": write what the button says`;
      if ((r.to === "book" || r.to === "page") && !r.toId) return `"${r.title}": choose ${r.to === "book" ? "the booking page" : "the page"} its button opens`;
      if (r.to === "url" && !r.url) return `"${r.title}": add the address its button opens`;
    }
  }
  if (p.form.after === "report" && !p.form.fields.some((f) => f.kind === "website" && f.required && !f.showIf)) return "A website report needs a required question for their website, asked to everyone";
  return null;
}

const f = (rid: string, kind: FieldKind, required: boolean, over: Partial<PageField> = {}): PageField => ({ ...newField(kind, rid), required, ...over });
export const startForm = (business: string, over: Partial<PageForm> = {}): PageForm => ({
  fields: [f("fname1", "name", true), f("femail", "email", true), f("fphone", "phone", false)],
  button: "Send",
  consent: `Email and text me about ${business}'s services. I can stop any time.`,
  after: "thanks",
  thanksTitle: "Thanks, we got it",
  thanksBody: "We'll get back to you within one business day.",
  nextPageId: "",
  bookingId: "",
  url: "",
  ...over,
});

export type PageTemplate = { key: string; kind: "page" | "form"; name: string; what: string; make: (business: string) => { name: string; blocks: Block[]; form: PageForm } };
export const TEMPLATES: PageTemplate[] = [
  {
    key: "review",
    kind: "page",
    name: "Free website review",
    what: "Offer to look over their site. The form sits beside the headline.",
    make: (b) => ({
      name: "Free website review",
      blocks: [
        { id: "hero1", type: "hero", heading: "See what your website is costing you in missed jobs", sub: "We'll look over your site the way a homeowner would, then send you a short list of what to fix first.", button: "Send me my review", side: "form", image: "", alt: "" },
        { id: "points1", type: "points", heading: "What we look at", items: [{ title: "The first five seconds", body: "Whether someone on a phone can tell what you do, where you work and how to reach you." }, { title: "Getting in touch", body: "How many taps it takes to call you or ask for a price." }, { title: "Being found", body: "How you show up when someone nearby searches for the work you do." }] },
        { id: "steps1", type: "steps", heading: "How it works", items: [{ title: "Send us your address", body: "Fill in the form with your website and the best way to reach you." }, { title: "We go through it", body: "A person looks at it. No automated report." }, { title: "You get the list", body: "Keep it and fix things yourself, or ask us to do it." }] },
        { id: "faq1", type: "faq", heading: "Fair questions", items: [{ title: "Is it really free?", body: "Yes. If you like what you read, we hope you'll hire us. If not, the list is yours." }, { title: "What if I don't have a website?", body: "Leave the box empty. We'll look at how you show up online without one." }] },
      ],
      form: startForm(b, { fields: [f("fname1", "name", true), f("fcomp1", "company", false), f("femail", "email", true), f("fphone", "phone", false), f("fsite1", "website", false)], button: "Send me my review", thanksTitle: "Your review is on its way", thanksBody: "We'll look at your site and email you within two business days." }),
    }),
  },
  {
    key: "report",
    kind: "page",
    name: "Instant website report",
    what: "They type in their website and see right away what's worth fixing.",
    make: (b) => ({
      name: "Instant website report",
      blocks: [
        { id: "hero1", type: "hero", heading: "Look at your website the way a homeowner does", sub: "Type in your address. In a few seconds you'll see how you look on Google, and what makes people leave before they call.", button: "Check my website", side: "form", image: "", alt: "" },
        { id: "points1", type: "points", heading: "What it checks", items: [{ title: "On a phone", body: "Whether the page fits the screen, and whether one tap calls you." }, { title: "On Google", body: "The headline and description people see before they ever reach you." }, { title: "Whether people trust it", body: "The lock in the address bar, your reviews, and a footer from this year." }] },
        { id: "faq1", type: "faq", heading: "Fair questions", items: [{ title: "What does it cost?", body: "Nothing. If you'd like help with what it finds, talk to us. If not, the list is yours." }, { title: "Do you change anything on my site?", body: "No. We open the front page once, like any visitor." }] },
      ],
      form: startForm(b, { fields: [f("fsite1", "website", true), f("fname1", "name", true), f("femail", "email", true), f("fphone", "phone", false)], button: "Check my website", after: "report", thanksTitle: "Thanks, we got it", thanksBody: "We couldn't open your website just now. We'll look at it ourselves and get back to you." }),
    }),
  },
  {
    key: "call",
    kind: "page",
    name: "Book an intro call",
    what: "A short page with your free times right on it. Needs a booking page.",
    make: (b) => ({
      name: "Book an intro call",
      blocks: [
        { id: "hero1", type: "hero", heading: "Fifteen minutes to see if we can help", sub: "Tell us how you get jobs now. We'll tell you plainly whether we'd be worth the money.", button: "Pick a time", side: "none", image: "", alt: "" },
        { id: "book1", type: "booking", heading: "Pick a time", bookingId: "" },
        { id: "points1", type: "points", heading: "What we'll talk about", items: [{ title: "Where your work comes from", body: "Referrals, Google, ads, repeat customers." }, { title: "What you'd like more of", body: "Bigger jobs, a certain service, a slow season filled." }, { title: "What it would cost", body: "A real number, on the call." }] },
      ],
      form: startForm(b),
    }),
  },
  {
    key: "contact",
    kind: "form",
    name: "Contact form",
    what: "Only a form, to put on a website you already have.",
    make: (b) => ({ name: "Contact form", blocks: [], form: startForm(b, { fields: [f("fname1", "name", true), f("fcomp1", "company", false), f("femail", "email", true), f("fphone", "phone", false), f("fmsg01", "long", false, { label: "How can we help?" })] }) }),
  },
  {
    key: "brief",
    kind: "form",
    name: "New client form",
    what: "What you need to start on somebody's website: their logo, photos and the basics, in three steps.",
    make: (b) => ({
      name: "New client form",
      blocks: [],
      form: startForm(b, {
        fields: [
          f("fname1", "name", true),
          f("fcomp1", "company", true),
          f("femail", "email", true),
          f("fphone", "phone", false),
          f("bwork1", "long", true, { label: "Which services do you offer, and where?", step: true }),
          f("bhour1", "text", false, { label: "When are you open?" }),
          f("bsite1", "text", false, { label: "A website you like the look of" }),
          f("blogo1", "file", false, { label: "Your logo", step: true }),
          f("bpics1", "file", false, { label: "Photos of your work" }),
          f("bmore1", "long", false, { label: "Anything else we should know?" }),
        ],
        thanksTitle: "Thanks, that's what we need",
        thanksBody: "We'll look through it and get back to you within one business day.",
      }),
    }),
  },
  {
    key: "survey",
    kind: "form",
    name: "A few questions first",
    what: "Three short steps. What they answer decides what they're asked next, and you learn who's a good fit before you call.",
    make: (b) => ({
      name: "A few questions first",
      blocks: [],
      form: startForm(b, {
        fields: [
          f("sneed1", "choice", true, { label: "What would help you most right now?", options: ["More calls", "A better website", "More reviews", "Something else"] }),
          f("sneed2", "text", true, { label: "What is it?", showIf: { id: "sneed1", is: ["Something else"] } }),
          f("ssize1", "choice", true, { label: "How many people work with you?", options: ["Just me", "2 to 5", "6 to 15", "More than 15"], step: true }),
          f("sads01", "choice", true, { label: "Do you pay for ads now?", options: ["Yes", "No"] }),
          f("sads02", "choice", false, { label: "About how much a month?", options: ["Under $500", "$500 to $2,000", "More than $2,000"], showIf: { id: "sads01", is: ["Yes"] } }),
          f("fname1", "name", true, { step: true }),
          f("fcomp1", "company", false),
          f("femail", "email", true),
          f("fphone", "phone", false),
        ],
        thanksBody: "We'll read your answers and get back to you within one business day.",
      }),
    }),
  },
  {
    key: "quiz",
    kind: "page",
    name: "Score quiz",
    what: "Six quick questions and a score at the end, with advice that fits. People leave their email to see it.",
    make: (b) => ({
      name: "Score quiz",
      blocks: [
        { id: "hero1", type: "hero", heading: "How easy are you to hire?", sub: "Answer six questions about how customers reach you. You'll see your score right away, and the first thing to fix.", button: "Start the quiz", side: "form", image: "", alt: "" },
        { id: "points1", type: "points", heading: "What the score is about", items: [{ title: "Answering", body: "What happens when someone calls while you're on a job." }, { title: "Being found", body: "What people see when they look you up before they call." }, { title: "Following up", body: "Whether a quote you sent last week gets a second look." }] },
      ],
      form: startForm(b, {
        fields: [
          f("qcall1", "choice", true, { label: "What happens when you miss a call?", options: ["They get a text back within minutes", "I call back the same day", "They leave a message", "I'm not sure"], points: [20, 10, 5, 0] }),
          f("qsite1", "choice", true, { label: "Can someone ask for a price on your website from their phone?", options: ["Yes, in under a minute", "Yes, but it takes a while", "No", "We don't have a website"], points: [15, 8, 0, 0], step: true }),
          f("qrevs1", "choice", true, { label: "How many Google reviews did you get in the last three months?", options: ["More than 10", "3 to 10", "1 or 2", "None"], points: [20, 12, 5, 0] }),
          f("qfoll1", "choice", true, { label: "What do you do when a quote goes quiet?", options: ["We follow up more than once", "We follow up once", "We wait to hear back"], points: [20, 10, 0], step: true }),
          f("qtime1", "choice", true, { label: "How soon do you answer someone who fills in your form?", options: ["Within an hour", "The same day", "In a few days", "We don't have a form"], points: [15, 8, 2, 0] }),
          f("qknow1", "choice", true, { label: "Do you know which ads or posts bring in your jobs?", options: ["Yes, for most jobs", "Roughly", "No"], points: [10, 5, 0] }),
          f("fname1", "name", true, { step: true }),
          f("fcomp1", "company", false),
          f("femail", "email", true),
        ],
        button: "Show my score",
        after: "result",
        showPoints: true,
        results: [
          newResult("rlow1", { title: "Customers have to work to hire you", body: "People are looking for you, but it takes them too much effort to get an answer. Start with missed calls. Someone who gets a text back within a few minutes will often wait for you instead of calling the next name on the list.", tag: "Quiz: low" }),
          newResult("rmid1", { from: 40, title: "You're easy to find, but jobs slip away", body: "Most of it works. What's missing is the second try: following up on quotes, and answering a new request while they're still thinking about it. That's usually the cheapest work you'll ever win.", tag: "Quiz: middle" }),
          newResult("rtop1", { from: 75, title: "You're easier to hire than most", body: "You answer, you follow up and people can find you. From here it's about more of the right jobs. Look at which ads and posts bring in your best customers, and put your money there.", tag: "Quiz: high" }),
        ],
      }),
    }),
  },
];
