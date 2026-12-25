import "server-only";
import postgres from "postgres";
import { drizzle, type PostgresJsDatabase } from "drizzle-orm/postgres-js";
import { sql } from "drizzle-orm";
import * as schema from "./schema";
import { databaseUrls } from "./urls";

export type Schema = typeof schema;
export type Db = PostgresJsDatabase<Schema>;
export type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
export type DbOrTx = Db | Tx;

type Clients = { ownerSql: postgres.Sql; appSql: postgres.Sql; ownerDb: Db; appDb: Db };

const globalForDb = globalThis as unknown as { __crmDb?: Clients };

function createClients(): Clients {
  const { owner: ownerUrl, app: appUrl } = databaseUrls();
  if (!ownerUrl || !appUrl) throw new Error("Database settings missing: set DATABASE_URL and APP_DATABASE_URL (or the Supabase integration plus APP_DB_PASSWORD)");
  // Serverless (Vercel) runs many small instances, so each keeps few connections.
  // Supabase's transaction pooler (port 6543) doesn't support prepared statements.
  const serverless = !!process.env.VERCEL;
  const opts = (url: string, max: number) => ({ max: serverless ? Math.min(max, 3) : max, onnotice: () => {}, prepare: !url.includes(":6543") });
  const ownerSql = postgres(ownerUrl, opts(ownerUrl, 5));
  const appSql = postgres(appUrl, opts(appUrl, 10));
  return {
    ownerSql,
    appSql,
    ownerDb: drizzle(ownerSql, { schema }),
    appDb: drizzle(appSql, { schema }),
  };
}

function clients(): Clients {
  if (!globalForDb.__crmDb) globalForDb.__crmDb = createClients();
  return globalForDb.__crmDb;
}

/**
 * Owner connection. Bypasses row-level security.
 * Only for: auth library, migrations, background jobs, webhooks and tenant resolution.
 * Every query through it must filter by organization explicitly.
 */
export const systemDb = (): Db => clients().ownerDb;

/** Raw owner-connection client (postgres.js), e.g. for advisory locks on a reserved connection. */
export const systemSql = (): postgres.Sql => clients().ownerSql;

/**
 * Run `fn` in a transaction on the RLS-restricted app connection,
 * scoped to one organization and acting user.
 */
export async function withTenant<T>(
  /** `onlyMine` hides other people's prospects from everything read here (see migration 0114). */
  scope: { organizationId: string; userId: string | null; onlyMine?: boolean },
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return clients().appDb.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.org_id', ${scope.organizationId}, true), set_config('app.user_id', ${scope.userId ?? ""}, true), set_config('app.only_mine', ${(scope.onlyMine && scope.userId) || ""}, true)`,
    );
    return fn(tx);
  });
}

/**
 * Owner-connection transaction that still sets the org/user settings so audit triggers
 * attribute changes correctly. Used by background jobs and webhooks.
 */
export async function withSystemTenant<T>(
  scope: { organizationId: string; userId?: string | null },
  fn: (tx: Tx) => Promise<T>,
): Promise<T> {
  return clients().ownerDb.transaction(async (tx) => {
    await tx.execute(
      sql`select set_config('app.org_id', ${scope.organizationId}, true), set_config('app.user_id', ${scope.userId ?? ""}, true)`,
    );
    return fn(tx);
  });
}

export async function closeDb() {
  const c = globalForDb.__crmDb;
  if (!c) return;
  await Promise.all([c.ownerSql.end(), c.appSql.end()]);
  globalForDb.__crmDb = undefined;
}
