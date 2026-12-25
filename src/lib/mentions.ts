import { andList } from "@/lib/utils";

/** "@Dana Reid" in a note or the team chat. Shared by the box you type in, what's shown and who gets the alert. */
export type Teammate = { userId: string; name: string; /** Not offered, but still shown as a mention. */ me?: boolean };
export const asTeam = (members: { userId: string; name: string }[], me: string | null): Teammate[] => members.map((m) => ({ userId: m.userId, name: m.name, ...(m.userId === me ? { me: true } : {}) }));
type Hit = { start: number; end: number; userIds: string[] };

const WORD = /[\p{L}\p{N}]/u;
const same = (a: string, b: string) => a.toLowerCase() === b.toLowerCase();

/** Every mention in a text. A full name wins over a first name, and two people with the same one are both meant. */
export function findMentions(text: string, team: Teammate[]): Hit[] {
  const names = team.map((t) => ({ ...t, name: t.name.trim() })).filter((t) => t.name);
  // The longest first, so "@Dana Reid-Smith" isn't taken for Dana Reid.
  const tries = [names, names.map((t) => ({ ...t, name: t.name.split(/\s+/)[0] }))].map((l) => l.sort((a, b) => b.name.length - a.name.length));
  const hits: Hit[] = [];
  for (let i = text.indexOf("@"); i >= 0; i = text.indexOf("@", i + 1)) {
    // An email address isn't a mention.
    if (i > 0 && /[\p{L}\p{N}._%+-]/u.test(text[i - 1])) continue;
    const at = (n: string) => same(text.slice(i + 1, i + 1 + n.length), n) && !WORD.test(text[i + 1 + n.length] ?? "");
    for (const list of tries) {
      const first = list.find((t) => at(t.name));
      if (!first) continue;
      hits.push({ start: i, end: i + 1 + first.name.length, userIds: list.filter((t) => same(t.name, first.name)).map((t) => t.userId) });
      break;
    }
  }
  return hits;
}

/** What somebody is typing after an @, up to where the cursor is, or null when they aren't mentioning anybody. */
export function typingMention(before: string): { from: number; typed: string } | null {
  const m = /(?:^|[^\p{L}\p{N}._%+-])@([\p{L}\p{N}'’-]*(?: [\p{L}\p{N}'’-]*)?)$/u.exec(before);
  return m ? { from: before.length - m[1].length - 1, typed: m[1] } : null;
}

/** Teammates whose name, or a part of it, starts with what's typed. */
export const matching = (typed: string, team: Teammate[]) => {
  const t = typed.toLowerCase();
  return team.filter((m) => !m.me && (m.name.toLowerCase().startsWith(t) || m.name.toLowerCase().split(/\s+/).some((w) => w.startsWith(t)))).slice(0, 6);
};

/** What to say once a note with mentions is saved. */
export const noteSaved = (missed: string[]) => (missed.length ? `Note added. ${andList(missed)} can't open this, so there's no alert for them.` : "Note added");
