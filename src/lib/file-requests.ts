/** Files a client is asked to send from their page. Shared by the page, the team's side and workflows. */
export const MAX_ASKED = 10;
export const MAX_ASKED_CHARS = 160;
/** A request to the server carries about 4 MB in all, whatever a file is. */
export const SEND_LIMIT = 4 * 1024 * 1024;

/** One thing a line, without the dashes and numbers people put in front. */
export function askedFor(words: string): string[] {
  const seen = new Set<string>();
  return words
    .split("\n")
    .map((l) => l.replace(/^\s*(?:[-*\u2022]|\d{1,2}[.)])(?:\s+|$)/, "").replace(/\s+/g, " ").trim())
    .filter((l) => l && !seen.has(l.toLowerCase()) && seen.add(l.toLowerCase()));
}

export function askedProblem(what: string[]): string | null {
  if (!what.length) return "Say what you need";
  if (what.length > MAX_ASKED) return `Ask for up to ${MAX_ASKED} things at a time`;
  return what.some((w) => w.length > MAX_ASKED_CHARS) ? `Keep each line under ${MAX_ASKED_CHARS} characters` : null;
}
