import { describe, expect, it } from "vitest";
import { databaseUrls } from "@/server/db/urls";

const supa = {
  SUPABASE_PROJECT_REF: "abc123",
  POSTGRES_POOLER_HOST: "aws-1-us-west-2.pooler.supabase.com",
  POSTGRES_USER: "postgres",
  POSTGRES_PASSWORD: "p@ss/word",
  APP_DB_PASSWORD: "apppw",
} as unknown as NodeJS.ProcessEnv;

describe("databaseUrls", () => {
  it("builds pooler URLs from the Supabase integration settings", () => {
    const { owner, app } = databaseUrls(supa);
    expect(owner).toBe("postgres://postgres.abc123:p%40ss%2Fword@aws-1-us-west-2.pooler.supabase.com:5432/postgres?sslmode=require");
    expect(app).toBe("postgres://crm_app.abc123:apppw@aws-1-us-west-2.pooler.supabase.com:6543/postgres?sslmode=require");
    const u = new URL(owner!);
    expect(decodeURIComponent(u.password)).toBe("p@ss/word");
  });
  it("prefers explicit URLs", () => {
    expect(databaseUrls({ ...supa, DATABASE_URL: "postgres://a", APP_DATABASE_URL: "postgres://b" } as NodeJS.ProcessEnv)).toEqual({ owner: "postgres://a", app: "postgres://b" });
  });
  it("leaves the app URL unset without APP_DB_PASSWORD", () => {
    expect(databaseUrls({ ...supa, APP_DB_PASSWORD: undefined } as NodeJS.ProcessEnv).app).toBeUndefined();
  });
});
