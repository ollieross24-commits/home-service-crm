import { config } from "dotenv";
import { afterAll, beforeEach, vi } from "vitest";

config({ path: ".env.test", override: true });

// next/headers & next/server are not available outside a request in tests.
vi.mock("next/server", () => ({ after: () => {} }));

// No test may depend on what the internet says about a made-up address.
vi.mock("node:dns/promises", async (real) => {
  const slow = async () => Promise.reject(Object.assign(new Error("no network in tests"), { code: "ETIMEOUT" }));
  return { ...(await real<object>()), resolveMx: slow, resolve4: slow, resolve6: slow };
});

beforeEach(async () => {
  const { resetDatabase } = await import("./db");
  await resetDatabase();
});

afterAll(async () => {
  const { closeDb } = await import("@/server/db/client");
  await closeDb();
});
