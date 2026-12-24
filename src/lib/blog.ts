import { videoEmbed } from "./landing-pages";

/**
 * Blog posts are plain words with a little formatting: "# " heading, "- " or "1. " list, "> " quote, **bold** and
 * [words](https://address). A picture or a YouTube or Vimeo link on a line of its own shows right there. Shared by the
 * editor and the public page, so the preview is the real thing.
 */
export type ArticlePiece = { kind: "text"; body: string } | { kind: "quote"; body: string } | { kind: "picture"; id: string; alt: string } | { kind: "video"; src: string };

export const MAX_BODY = 40_000;
const PICTURE = /^!\[([^\]\n]*)\]\(picture:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)$/i;
const LINK = /\[([^\]\n]{1,300})\]\(https?:\/\/[^\s<>"')]+\)/g;

/** Stands in for the description of a picture until somebody writes one. */
export const PICTURE_WORDS = "Say what's in the picture";
export const pictureLine = (id: string, alt: string) => `![${alt.replace(/[[\]\n]/g, " ").trim()}](picture:${id})`;

export function articlePieces(body: string): ArticlePiece[] {
  const out: ArticlePiece[] = [];
  const add = (kind: "text" | "quote", line: string) => {
    const last = out.at(-1);
    if (last?.kind === kind) last.body += `\n${line}`;
    else if (line || kind === "quote") out.push({ kind, body: line });
  };
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.trim();
    const pic = PICTURE.exec(line);
    const src = /^https:\/\/\S+$/.test(line) ? videoEmbed(line) : null;
    if (pic) out.push({ kind: "picture", alt: pic[1].trim(), id: pic[2].toLowerCase() });
    else if (src) out.push({ kind: "video", src });
    else if (line.startsWith(">")) add("quote", line.replace(/^>\s?/, ""));
    else add("text", line);
  }
  return out;
}

export const pictureIds = (body: string) => [...new Set(articlePieces(body).flatMap((p) => (p.kind === "picture" ? [p.id] : [])))];

const LIST = /^([-*]|\d{1,2}[.)])\s+/;

/** The words alone, without the marks. */
const words = (body: string, keep: (line: string) => boolean = () => true) =>
  articlePieces(body)
    .flatMap((p) => (p.kind === "text" || p.kind === "quote" ? p.body.split("\n").filter((l) => !/^#{1,3}\s/.test(l) && keep(l)) : []))
    .map((l) => l.replace(LIST, "").replace(LINK, "$1").replaceAll("**", ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();

/** What the list, Google and a shared link say about a post. */
export function postSummary(p: { summary: string | null; body: string }, max = 160): string {
  // List items have no full stops, so they only read well when there is nothing else.
  const text = p.summary?.trim() || words(p.body, (l) => !LIST.test(l)) || words(p.body);
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  return `${cut.slice(0, cut.lastIndexOf(" ") > max / 2 ? cut.lastIndexOf(" ") : cut.length).replace(/[\s,;:.]+$/, "")}…`;
}

export const readMinutes = (body: string) => Math.max(1, Math.round(words(body).split(" ").length / 220));

/** What stops a post from going out, in plain words, or null. */
export function postProblem(p: { title: string; body: string }): string | null {
  if (!p.title.trim()) return "Give it a title";
  if (!words(p.body)) return "Write something first";
  if (articlePieces(p.body).some((x) => x.kind === "picture" && x.alt === PICTURE_WORDS)) return "Say what's in each picture, for people who can't see it";
  // Ready-made outlines and AI drafts leave gaps like [price]. A link's words are followed by its address.
  const gap = /(?<!!)\[[^\]\n]{2,400}\](?!\()/.exec(p.body) ?? /\[[^\]\n]{2,400}\]/.exec(p.title);
  return gap ? `Fill in or remove ${gap[0].length > 60 ? `${gap[0].slice(0, 58)}…]` : gap[0]}` : null;
}

export type PostState = "draft" | "waiting" | "live";
export const postState = (publishedAt: Date | string | null, now = new Date()): PostState => (!publishedAt ? "draft" : new Date(publishedAt) > now ? "waiting" : "live");

// ---- Ready-made outlines ----

export const POST_STARTS: { key: string; name: string; what: string; title: string; topic: string; body: string }[] = [
  {
    key: "story",
    name: "How a client got there",
    what: "What was wrong, what you changed and what happened. The kind of post prospects ask for on calls.",
    title: "How [client] went from [before] to [after]",
    topic: "Client stories",
    body: "[Start with the result, in one sentence with a number in it.]\n\n# What was wrong\n\n[What did they tell you on the first call? What was it costing them?]\n\n# What we changed\n\n1. [The first thing you did]\n2. [The second]\n3. [The third]\n\n# What happened\n\n[Numbers before and after, and over how long. Only use ones the client has agreed to share.]\n\n> [A sentence the client said about it]\n\n# If this sounds like your business\n\n[The one thing to do first.]",
  },
  {
    key: "question",
    name: "Answer a question you always get",
    what: "Take the question from your last sales call. People type the same one into Google.",
    title: "[The question, in the words people use]",
    topic: "Questions",
    body: "[Answer it in the first two sentences. Everything after this is for people who want the details.]\n\n# What it depends on\n\n- [The first thing, and how it changes the answer]\n- [The second]\n- [The third]\n\n# An example\n\n[A real case with real numbers.]\n\n# What to do next\n\n[One step they can take today, with or without you.]",
  },
  {
    key: "list",
    name: "A checklist",
    what: "Things an owner can check on their own in ten minutes.",
    title: "[Number] things to check before you [do something]",
    topic: "Checklists",
    body: "[Who this is for, and how long it takes.]\n\n1. **[The first check]** [How to do it, and what a good result looks like.]\n2. **[The second check]** [How to do it, and what a good result looks like.]\n3. **[The third check]** [How to do it, and what a good result looks like.]\n\n# If you found a problem\n\n[Which one to fix first, and why.]",
  },
];
