import { config } from "dotenv";
import { afterAll, beforeEach, vi } from "vitest";

config({ path: ".env.test", override: true });

// next/headers & next/server are not available outside a request in tests.
vi.mock("next/server", () => ({ after: () => {} }));

beforeEach(async () => {
  const { resetDatabase } = await import("./db");
  await resetDatabase();
});

afterAll(async () => {
  const { closeDb } = await import("@/server/db/client");
  await closeDb();
});
