import "server-only";
import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { Resend } from "resend";
import { systemDb, type Tx } from "@/server/db/client";
import { emailProblems, mailDomains } from "@/server/db/schema";
import { MOST_TRIES, type AddressProblem, type EmailProblem } from "@/lib/email-problems";
import { mailDomain } from "@/lib/email-typo";
import { precondition } from "@/server/domain/_core/errors";
import { checkMailDomains } from "./domains";
import { platformEmail } from "./index";

/**
 * Addresses that don't work, per business. Emailing them again gets the business's own domain, and the Resend account
 * everybody shares, a bad name with mail services.
 */
const B = emailProblems;
type Db = Pick<Tx, "select">;

/** The addresses out of these that emails can't go to, by address in lower case. */
export async function badAddresses(db: Db, organizationId: string, addresses: string[]): Promise<Map<string, AddressProblem>> {
  const all = [...new Set(addresses.map((a) => a.trim().toLowerCase()))].filter(Boolean);
  const out = new Map<string, AddressProblem>();
  for (let i = 0; i < all.length; i += 1000)
    for (const r of await db.select().from(B).where(and(eq(B.organizationId, organizationId), inArray(B.address, all.slice(i, i + 1000)), isNull(B.clearedAt))))
      out.set(r.address, { address: r.address, kind: r.kind as "bounced", reason: r.reason, at: r.at.toISOString(), canRetry: r.kind !== "spam" && r.times < MOST_TRIES });
  const domains = [...new Set(all.flatMap((a) => mailDomain(a) ?? []))];
  const nowhere = new Map<string, Date>();
  for (let i = 0; i < domains.length; i += 1000)
    for (const d of await db.select().from(mailDomains).where(and(inArray(mailDomains.domain, domains.slice(i, i + 1000)), eq(mailDomains.ok, false)))) nowhere.set(d.domain, d.checkedAt);
  for (const a of nowhere.size ? all : []) {
    const d = mailDomain(a);
    const at = d && !out.has(a) && nowhere.get(d);
    if (at) out.set(a, { address: a, kind: "nowhere", reason: `Nothing at ${d} takes email.`, at: at.toISOString(), canRetry: true });
  }
  return out;
}
export const badAddress = async (db: Db, organizationId: string, address: string | null | undefined) => (address ? ((await badAddresses(db, organizationId, [address])).get(address.trim().toLowerCase()) ?? null) : null);

/** Writes down that an address doesn't work. Counts how often it came back after somebody tried again. */
export async function markAddress(tx: Pick<Tx, "insert">, organizationId: string, address: string, p: EmailProblem) {
  await tx
    .insert(B)
    .values({ organizationId, address: address.trim().toLowerCase(), kind: p.kind, reason: p.reason, at: new Date() })
    .onConflictDoUpdate({
      target: [B.organizationId, B.address],
      set: {
        // Somebody who said it's spam stays that way, whatever comes back later.
        kind: sql`case when ${B.kind} = 'spam' then 'spam' else excluded.kind end`,
        reason: sql`case when ${B.kind} = 'spam' then ${B.reason} else excluded.reason end`,
        times: sql`case when ${B.clearedAt} is null then ${B.times} else ${B.times} + 1 end`,
        at: sql`excluded.at`,
        clearedAt: null,
      },
    });
}

/** Lets emails go to an address again. Not after somebody marked one as spam: that's a no from them. */
export async function retryAddress(organizationId: string, address: string) {
  const db = systemDb();
  const found = await badAddress(db, organizationId, address);
  if (!found) return;
  if (found.kind === "spam") throw precondition("They marked an email from you as spam, so Squall won't email them again. Call or text them instead.");
  if (found.kind === "nowhere") {
    await checkMailDomains([address], { again: true });
    if ((await badAddress(db, organizationId, address))?.kind === "nowhere") throw precondition(`${mailDomain(address)} still can't get email. Check the spelling with them.`);
    return;
  }
  if (!found.canRetry) throw precondition(`Emails to this address came back ${MOST_TRIES} times. Ask them for another one.`);
  const p = await platformEmail();
  if (p) {
    // Resend keeps a list of its own and wouldn't deliver either. A key that can only send can't change it.
    const list = new Resend(p.apiKey).suppressions;
    const r = await list.get(found.address).catch(() => null);
    if (r?.data?.origin === "complaint") throw precondition("An email to this address was marked as spam, so the mail service won't deliver to it again. Ask them for another one.");
    if (r?.data) await list.remove(found.address).catch(() => null);
  }
  await db.update(B).set({ clearedAt: new Date() }).where(and(eq(B.organizationId, organizationId), eq(B.address, found.address), eq(B.kind, "bounced")));
}
