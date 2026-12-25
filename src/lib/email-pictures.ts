/**
 * A picture in an email is written on a line of its own as ![what it shows](picture:id), like in a blog post. One that
 * opens something when it's tapped is written as [![what it shows](picture:id)](address).
 */

export type EmailPicture = { raw: string; at: number; id: string; alt: string; /** An address, or a detail such as {{book.intro}}. */ to: string | null };
/** The copy that goes in emails, and how wide that copy is. */
export type EmailCopy = { src: string; width: number; height: number };
export type EmailCopies = ReadonlyMap<string, EmailCopy>;

export const MOST_PICTURES = 10;
const ONE = String.raw`!\[([^[\]\n]{0,200})\]\(picture:([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\)`;
const PICTURE = () => new RegExp(String.raw`\[${ONE}\]\(([^()\n]{0,2000})\)|${ONE}`, "gi");

export const emailPictures = (body: string): EmailPicture[] =>
  [...body.matchAll(PICTURE())].map((m) => ({ raw: m[0], at: m.index, alt: (m[1] ?? m[4]).trim(), id: (m[2] ?? m[5]).toLowerCase(), to: m[3]?.trim() ?? null }));

/** Always reads back as one picture. */
export function emailPictureText(id: string, alt: string, to: string | null): string {
  const one = `![${alt.replace(/[[\]\s]+/g, " ").trim().slice(0, 200)}](picture:${id})`;
  return to ? `[${one}](${to.replaceAll("(", "%28").replaceAll(")", "%29")})` : one;
}

/** The message with something else in place of each picture. */
export function swapPictures(body: string, by: (p: EmailPicture) => string): string {
  let out = "";
  let from = 0;
  for (const p of emailPictures(body)) {
    out += body.slice(from, p.at) + by(p);
    from = p.at + p.raw.length;
  }
  return out + body.slice(from);
}

/** Takes one picture out, or puts something else there, without leaving a gap in the message. */
export function changePicture(body: string, p: EmailPicture, text: string): string {
  const [before, after] = [body.slice(0, p.at), body.slice(p.at + p.raw.length)];
  return text ? before + text + after : [before.trimEnd(), after.trimStart()].filter(Boolean).join("\n\n");
}

/** Phones show it as wide as the screen allows. Tall ones stay under a screenful. */
const TALLEST = 640;
export const shownWidth = (c: { width: number; height: number }, room: number) => Math.max(1, Math.round(Math.min(c.width, room, (TALLEST * c.width) / Math.max(1, c.height))));
