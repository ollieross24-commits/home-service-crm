import { execSync } from "node:child_process";
import postgres from "postgres";
import { config } from "dotenv";

export default async function globalSetup() {
  const env = config({ path: ".env.e2e", processEnv: {} }).parsed!;
  const sql = postgres(env.DATABASE_URL, { max: 1, onnotice: () => {} });
  await sql.unsafe(`drop schema if exists drizzle cascade; drop schema public cascade; create schema public; grant usage on schema public to public;`);
  await sql.end();
  execSync("npx tsx scripts/migrate.ts", { stdio: "inherit", env: { ...process.env, DOTENV_PATH: ".env.e2e" } });
}
