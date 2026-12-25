import { expect, test } from "@playwright/test";
import { createCipheriv, randomBytes } from "node:crypto";
import { config } from "dotenv";
import { db, shot, signUpAgency } from "./support";

test.describe.configure({ mode: "serial" });
test.use({ actionTimeout: 15_000 });

/** Same format as src/server/security/crypto.ts, so a connected business can be set up without calling Cloudflare. */
function encrypted(value: unknown) {
  const key = Buffer.from(config({ path: ".env.e2e", processEnv: {} }).parsed!.DATA_ENCRYPTION_KEY, "base64");
  const iv = randomBytes(12);
  const c = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(JSON.stringify(value), "utf8"), c.final()]);
  return ["v1", ...[iv, c.getAuthTag(), body].map((b) => b.toString("base64url"))].join(".");
}

test("AI drafts stay hidden until a free Cloudflare account is connected", async ({ page }) => {
  const org = await signUpAgency(page, { name: "Ada Draft", email: "ada@drafts.test", password: "drafts-pass-123" }, "Drafty Agency");
  const [p] = await db`insert into outbound_prospects (organization_id, company, phone) values (${org}, 'Maple Dental', '+19025550188') returning id`;
  await db`insert into outbound_notes (organization_id, prospect_id, body) values (${org}, ${p.id}, 'Wants a price for three chairs.')`;
  await page.goto(`/outbound/prospects/${p.id}`);
  await expect(page.getByText("Wants a price for three chairs.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Sum up" })).toHaveCount(0);

  await page.goto("/settings/integrations");
  await page.getByRole("button", { name: "Connect free AI" }).click();
  await page.getByLabel("Account ID").fill("not-an-id");
  await page.getByLabel("API token").fill("x".repeat(40));
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Account ID is 32 letters and numbers" })).toBeVisible();
  await shot(page, "ai-connect");
  await page.keyboard.press("Escape");

  await db`insert into integration_connections (organization_id, provider, meta, secret) values (${org}, 'ai', '{}', ${encrypted({ accountId: "a".repeat(32), token: "t".repeat(40) })})`;
  await page.goto(`/outbound/prospects/${p.id}`);
  await expect(page.getByRole("button", { name: "Sum up" })).toBeVisible();
  await shot(page, "ai-prospect");
  await page.goto("/settings/integrations");
  await shot(page, "ai-connected");
});
