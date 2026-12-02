import { config } from "dotenv";
config({ path: process.env.DOTENV_PATH ?? ".env.local" });
import postgres from "postgres";
import { drizzle } from "drizzle-orm/postgres-js";
import { migrate } from "drizzle-orm/postgres-js/migrator";
import { databaseUrls } from "../src/server/db/urls";

const lit = (s: string) => `'${s.replace(/'/g, "''")}'`;

/**
 * Lets the restricted app role (crm_app) log in with the password in APP_DATABASE_URL.
 * Needed on hosted Postgres such as Supabase, where we can't create the login by hand.
 * Supabase's pooler expects the user name as "crm_app.<project-ref>", so the suffix is ignored.
 */
async function setAppLogin(sql: postgres.Sql) {
  const appUrl = databaseUrls().app;
  if (!appUrl) return;
  const u = new URL(appUrl);
  const role = decodeURIComponent(u.username).split(".")[0];
  const password = decodeURIComponent(u.password);
  if (role !== "crm_app" || !password) return;
  const [r] = await sql<{ admin: boolean; canLogin: boolean }[]>`
    select pg_has_role(current_user, 'crm_app', 'MEMBER WITH ADMIN OPTION') or rolsuper as admin,
           (select rolcanlogin from pg_roles where rolname = 'crm_app') as "canLogin"
    from pg_roles where rolname = current_user`;
  if (!r.admin && r.canLogin) return; // local setups where crm_app's login was made by hand
  await sql.unsafe(`ALTER ROLE crm_app WITH LOGIN PASSWORD ${lit(password)}`);
  await sql.unsafe(`GRANT USAGE ON SCHEMA public TO crm_app`);
  console.log("crm_app login set");
}

/**
 * Supabase exposes every table in `public` to its Data API roles (anon, authenticated).
 * This app never uses that API, so shut it off: only the app's own connections can read data.
 */
async function closeSupabaseDataApi(sql: postgres.Sql) {
  const roles = await sql<{ rolname: string }[]>`select rolname from pg_roles where rolname in ('anon', 'authenticated')`;
  for (const { rolname } of roles) {
    await sql.unsafe(`REVOKE ALL ON ALL TABLES IN SCHEMA public FROM ${rolname}`);
    await sql.unsafe(`REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM ${rolname}`);
    await sql.unsafe(`REVOKE ALL ON ALL FUNCTIONS IN SCHEMA public FROM ${rolname}`);
    await sql.unsafe(`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM ${rolname}`);
    await sql.unsafe(`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON SEQUENCES FROM ${rolname}`);
    await sql.unsafe(`ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON FUNCTIONS FROM ${rolname}`);
  }
  if (roles.length) console.log("Supabase Data API access removed for", roles.map((r) => r.rolname).join(", "));
}

async function main() {
  const url = databaseUrls().owner;
  if (!url) throw new Error("Database settings missing: set DATABASE_URL (or connect the Supabase integration)");
  const sql = postgres(url, { max: 1, onnotice: () => {}, prepare: !url.includes(":6543") });
  await migrate(drizzle(sql), { migrationsFolder: "db/migrations" });
  await setAppLogin(sql);
  await closeSupabaseDataApi(sql);
  await sql.end();
  console.log("migrations applied");
}
main().catch((e) => {
  console.error(e);
  process.exit(1);
});
