/** Rules for the discussion in a course, shared by the pages and the server. */
export const MAX_TITLE = 140;
export const MAX_WORDS = 4000;
export const PER_PAGE = 20;
/** How much somebody new can write before the agency has looked at any of it. */
export const MAX_WAITING = 3;
/** Enough for any real conversation, and it keeps one page readable. */
export const MAX_REPLIES = 300;

/** What other people taking the course see: "Dana MacLeod" is "Dana M.". */
export function shortName(name: string): string {
  const [first = "", ...rest] = name.trim().split(/\s+/);
  const last = [...(rest.at(-1) ?? "")][0];
  return last ? `${first} ${last.toUpperCase()}.` : first || "Someone";
}

/** Someone's own words, without the characters that can hide or turn around what's written. */
export const cleanWords = (s: string) =>
  s
    .replace(/\r\n?/g, "\n")
    .replace(/[\u0000-\u0009\u000b-\u001f\u007f-\u009f\u00ad\u200b\u200e\u200f\u202a-\u202e\u2060-\u206f]/g, " ")
    .replace(/[ ]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();

/** The start of what somebody wrote, for a list. */
export function excerpt(body: string, max = 160): string {
  const text = body.replace(/\*\*|^(#{1,3}|[-*]|\d{1,2}[.)])\s+/gm, "").replace(/\s+/g, " ").trim();
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const at = cut.lastIndexOf(" ");
  return `${cut.slice(0, at > max / 2 ? at : cut.length).replace(/[\s,;:.]+$/, "")}…`;
}

export const repliesText = (n: number) => (n === 1 ? "1 reply" : `${n} replies`);
