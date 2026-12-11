import { expect, test } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });

const PW = "brand-new-password-1"; // set by 01-foundation's password reset test

test("owner makes a link for Claude, it answers over HTTP, and turning it off stops it", async ({ page, request }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/settings/connect-ai");
  await page.getByLabel("Name this link").fill("E2E Claude");
  await page.getByRole("button", { name: "Make a link" }).click();
  await expect(page.getByText("only shown this once")).toBeVisible();
  const url = new URL(await page.getByRole("textbox", { name: "Link", exact: true }).inputValue());
  const [{ n: emailsBefore }] = await db`select count(*)::int as n from outbound_emails where category not like 'notification.%'`;

  const rpc = (method: string, params?: object) => request.post(url.pathname, { data: { jsonrpc: "2.0", id: 1, method, params } });
  const init = await (await rpc("initialize", { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "e2e", version: "1" } })).json();
  expect(init.result.serverInfo.name).toBe("Squall");
  const list = await (await rpc("tools/list")).json();
  const names = list.result.tools.map((t: { name: string }) => t.name);
  expect(names).toContain("list_jobs");
  expect(names).not.toContain("add_note"); // changes are off by default
  const found = await (await rpc("tools/call", { name: "search_customers", arguments: { query: "Jane" } })).json();
  expect(found.result.content[0].text).toContain("Jane");
  expect((await request.post(url.pathname.replace(/sq_.*/, "sq_" + "z".repeat(43)), { data: {} })).status()).toBe(404);
  expect((await request.get(url.pathname)).status()).toBe(405);

  await page.reload();
  await expect(page.getByText(/Last used/)).toBeVisible(); // it has been used
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Turn off E2E Claude" }).click();
  await expect(page.getByText("E2E Claude")).toHaveCount(0);
  expect((await rpc("ping")).status()).toBe(404);
  const [{ n: emailsAfter }] = await db`select count(*)::int as n from outbound_emails where category not like 'notification.%'`;
  expect(emailsAfter).toBe(emailsBefore);
});
