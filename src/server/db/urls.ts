/**
 * Works out the two database connection strings.
 *
 * DATABASE_URL / APP_DATABASE_URL win when set. Otherwise they are built from the
 * settings Vercel's Supabase integration adds (POSTGRES_PASSWORD, POSTGRES_POOLER_HOST,
 * SUPABASE_PROJECT_REF ...), so nobody has to copy the database password by hand.
 * Both go through Supabase's pooler because Vercel functions can't reach the IPv6-only
 * direct host: the owner on the session pooler (5432), the app role on the transaction pooler (6543).
 *
 * The app role (crm_app) needs its own password: APP_DB_PASSWORD.
 */
export function databaseUrls(env: NodeJS.ProcessEnv = process.env): { owner?: string; app?: string } {
  const ref = env.SUPABASE_PROJECT_REF;
  const host = env.POSTGRES_POOLER_HOST;
  const db = env.POSTGRES_DATABASE || "postgres";
  const pooled = (user: string, password: string, port: number) =>
    `postgres://${encodeURIComponent(`${user}.${ref}`)}:${encodeURIComponent(password)}@${host}:${port}/${db}?sslmode=require`;
  const supabase = !!(ref && host);

  const owner =
    env.DATABASE_URL ||
    (supabase && env.POSTGRES_PASSWORD ? pooled(env.POSTGRES_USER || "postgres", env.POSTGRES_PASSWORD, 5432) : undefined);
  const app = env.APP_DATABASE_URL || (supabase && env.APP_DB_PASSWORD ? pooled("crm_app", env.APP_DB_PASSWORD, 6543) : undefined);
  return { owner, app };
}
