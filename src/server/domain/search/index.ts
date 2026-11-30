import "server-only";
import { and, eq, ilike, or } from "drizzle-orm";
import { memberships, user } from "@/server/db/schema";
import { query } from "../_core/command";
import { can, type Actor } from "../_core/actor";

export type SearchResult = { type: string; id: string; title: string; subtitle?: string; href: string };

type Provider = (actor: Actor, q: string) => Promise<SearchResult[]>;

const providers: Provider[] = [
  async (actor, q) => {
    if (!can(actor, "team.view")) return [];
    const pattern = `%${q}%`;
    const rows = await query(actor, null, (tx) =>
      tx
        .select({ id: memberships.id, name: user.name, email: user.email, title: memberships.title })
        .from(memberships)
        .innerJoin(user, eq(user.id, memberships.userId))
        .where(and(eq(memberships.organizationId, actor.organizationId), or(ilike(user.name, pattern), ilike(user.email, pattern))))
        .limit(5),
    );
    return rows.map((r) => ({ type: "Team", id: r.id, title: r.name, subtitle: r.title ?? r.email, href: `/team?member=${r.id}` }));
  },
];

export function registerSearchProvider(p: Provider) {
  providers.push(p);
}

/** Global search across every module the actor can see. */
export async function globalSearch(actor: Actor, raw: string): Promise<SearchResult[]> {
  const q = raw.trim().slice(0, 80);
  if (q.length < 2) return [];
  const results = await Promise.all(providers.map((p) => p(actor, q).catch(() => [] as SearchResult[])));
  return results.flat().slice(0, 20);
}
