import "server-only";
import { resolve4, resolve6, resolveMx } from "node:dns/promises";
import { inArray, sql } from "drizzle-orm";
import { systemDb } from "@/server/db/client";
import { mailDomains } from "@/server/db/schema";
import { mailDomain } from "@/lib/email-typo";

/**
 * Whether the part after the @ can get email at all. Only the internet's address book (DNS) is asked, never the mail
 * service itself, so nobody notices and it costs nothing. It can't tell whether the person has a mailbox there.
 */
const D = mailDomains;
const DAY = 86_400_000;
const AT_ONCE = 20;
const slow = <T>(p: Promise<T>) => Promise.race([p, new Promise<never>((_, no) => setTimeout(() => no(Object.assign(new Error("slow"), { code: "ETIMEOUT" })), 2500).unref())]);
const codeOf = (e: unknown) => String((e as { code?: unknown })?.code);

/** true: it can. false: it surely can't. null: nobody can tell right now. */
async function takesMail(domain: string): Promise<boolean | null> {
  try {
    const mx = await slow(resolveMx(domain));
    // A single empty name is how a domain says that it never takes email.
    if (mx.length) return mx.some((m) => m.exchange && m.exchange !== ".");
  } catch (e) {
    if (codeOf(e) === "ENOTFOUND") return false;
    if (codeOf(e) !== "ENODATA") return null;
  }
  // Without a mail record, email goes to the website's own machine.
  for (const ask of [resolve4, resolve6]) {
    try {
      if ((await slow(ask(domain))).length) return true;
    } catch (e) {
      if (!["ENODATA", "ENOTFOUND"].includes(codeOf(e))) return null;
    }
  }
  return false;
}

/** Looks up what isn't known yet, or not lately, and remembers it for everybody. Stops when time is up; the rest waits. */
export async function checkMailDomains(addresses: (string | null | undefined)[], o: { ms?: number; again?: boolean } = {}): Promise<void> {
  const all = [...new Set(addresses.flatMap((a) => (a && mailDomain(a)) || []))];
  if (!all.length) return;
  const db = systemDb();
  const now = Date.now();
  const known = new Set<string>();
  // One email on its own can afford a new look, so a domain that's back is found out the same hour.
  const badFor = all.length === 1 ? 10 * 60_000 : DAY;
  if (!o.again)
    for (let i = 0; i < all.length; i += 1000)
      for (const r of await db.select().from(D).where(inArray(D.domain, all.slice(i, i + 1000)))) if (now - r.checkedAt.getTime() < (r.ok ? 60 * DAY : badFor)) known.add(r.domain);
  const todo = all.filter((d) => !known.has(d));
  const end = now + (o.ms ?? 5000);
  const found: { domain: string; ok: boolean }[] = [];
  await Promise.all(
    Array.from({ length: Math.min(AT_ONCE, todo.length) }, async () => {
      for (let d = todo.pop(); d && Date.now() < end; d = todo.pop()) {
        const ok = await takesMail(d);
        if (ok !== null) found.push({ domain: d, ok });
      }
    }),
  );
  // When even Gmail can't be found, it's our own connection that's broken, not their address.
  const sure = found.every((f) => f.ok) || (await takesMail("gmail.com")) === true ? found : found.filter((f) => f.ok);
  for (let i = 0; i < sure.length; i += 500)
    await db.insert(D).values(sure.slice(i, i + 500).map((f) => ({ ...f, checkedAt: new Date() }))).onConflictDoUpdate({ target: D.domain, set: { ok: sql`excluded.ok`, checkedAt: sql`excluded.checked_at` } });
}
