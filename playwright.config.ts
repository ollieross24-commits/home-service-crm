import { defineConfig, devices } from "@playwright/test";
import { config } from "dotenv";
import { existsSync } from "node:fs";

const CHROMIUM = process.env.PW_CHROMIUM_PATH ?? "/opt/pw-browsers/chromium";

const env = config({ path: ".env.e2e", processEnv: {} }).parsed ?? {};

export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 60_000,
  expect: { timeout: 10_000 },
  reporter: [["list"]],
  globalSetup: "./tests/e2e/global-setup.ts",
  use: {
    baseURL: "http://localhost:3100",
    trace: "off",
    screenshot: "only-on-failure",
    // Use the preinstalled Chromium when present (CI images / cloud sandboxes).
    launchOptions: existsSync(CHROMIUM) ? { executablePath: CHROMIUM } : {},
  },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"] }, testMatch: /mobile\..*\.spec\.ts/ },
  ],
  webServer: {
    command: "npx next dev -p 3100",
    url: "http://localhost:3100/login",
    reuseExistingServer: true,
    timeout: 180_000,
    // Test-only Quo webhook signing secret so the inbox test can post signed webhooks.
    // Emails go to a stand-in that a test starts itself, never to the real Resend. The same goes for Meta, the AI and Twilio.
    // Made-up Stripe keys: pages that take cards show up, and nothing can really be charged.
    env: { QUO_WEBHOOK_SECRET: "ZTJlLW9ubHktcXVvLXNlY3JldA==", STRIPE_SECRET_KEY: "sk_test_e2e_made_up", STRIPE_WEBHOOK_SECRET: "whsec_e2e_made_up", RESEND_BASE_URL: "http://localhost:3199", META_GRAPH_URL: "http://localhost:3198", CLOUDFLARE_API_URL: "http://localhost:3197", TWILIO_API_URL: "http://localhost:3196", ...env, NEXT_TELEMETRY_DISABLED: "1" },
  },
});
