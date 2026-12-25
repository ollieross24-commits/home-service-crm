import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("pages open on an address of your own, and nothing else does", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Olive Owner", email: "olive@address.test", password: "own-address-12345" }, "Northlight Agency");
  const host = `go-${Math.random().toString(36).slice(2, 8)}.localhost`;

  await page.goto("/outbound/pages/new?from=review");
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Free review");
  await page.getByRole("switch", { name: "Live" }).click();
  await page.waitForURL(/\/outbound\/pages\/[0-9a-f-]{36}$/);
  await expect.poll(async () => (await db`select live from outbound_pages where organization_id = ${org}`)[0]?.live).toBe(true);
  const [{ slug }] = await db`select slug from outbound_pages where organization_id = ${org}`;

  // Writing it down, with a warning when it would take a whole website.
  await page.goto("/outbound/pages");
  await shot(page, "address-none");
  await page.getByRole("button", { name: "Use your own address" }).click();
  await page.getByRole("textbox", { name: "Address" }).fill("https://northlight.example/");
  await expect(page.getByText("A website that's on northlight.example now stops showing.")).toBeVisible();
  await shot(page, "address-whole");
  await page.getByRole("textbox", { name: "Address" }).fill("go.northlight.example");
  await expect(page.getByText("That's the whole domain")).toBeHidden();
  await page.getByLabel("What it opens by itself").selectOption({ label: "Free review" });
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Not connected yet")).toBeVisible();
  await page.getByRole("button", { name: "Check it now" }).click();
  await expect(page.getByText("It doesn't work yet")).toBeVisible({ timeout: 20_000 });
  await shot(page, "address-waiting");

  // No real domain leads to a test, so the rest starts from one that did.
  await db`update outbound_sites set host = ${host}, verified_at = now(), problem = null where organization_id = ${org}`;
  await page.reload();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await expect(page.getByText("The address by itself opens Free review.")).toBeVisible();
  await shot(page, "address-connected");

  const v = await (await browser.newContext()).newPage();
  const at = `http://${host}:3100`;
  await v.goto(`${at}/`);
  const title = await v.title();
  expect(title).toContain("Northlight Agency");
  await expect(v.locator('link[rel="canonical"]')).toHaveAttribute("href", `${at}/${slug}`);
  await v.goto(`${at}/${slug}`);
  expect(await v.title()).toBe(title);
  await shot(v, "address-page");
  // The form works there too.
  await v.getByLabel("Your name").fill("Vera Visitor");
  await v.getByLabel("Email", { exact: false }).first().fill("vera@visitor.test");
  await v.getByRole("button", { name: "Send me my review" }).click();
  await expect.poll(async () => (await db`select count(*)::int as n from outbound_submissions where organization_id = ${org}`)[0].n).toBe(1);

  // No sign-in and no app.
  const status = (path: string) => v.evaluate(async (x) => (await fetch(x, { redirect: "manual" })).status, path);
  for (const path of ["/login", "/sign-in", "/dashboard", "/outbound", "/api/auth/get-session", "/p/invoice/abc", "/manifest.webmanifest"]) expect(await status(path), path).toBe(404);
  const none = await v.goto(`${at}/nothing-here`);
  expect(none!.status()).toBe(404);
  expect(none!.headers()["strict-transport-security"]).toBe("max-age=63072000");
  await expect(v.getByRole("heading", { name: "This page isn't here" })).toBeVisible();
  await expect(v.getByText(/squall/i)).toHaveCount(0);
  await shot(v, "address-missing");
  await v.getByRole("link", { name: "Go to Northlight Agency" }).click();
  expect(await v.title()).toBe(title);
  expect(await status("/robots.txt")).toBe(200);
  // Squall itself is where it was.
  expect((await v.request.get("http://localhost:3100/")).status()).toBe(200);
  expect((await v.request.get(`http://localhost:3100/l/${slug}`)).headers()["strict-transport-security"]).toContain("includeSubDomains");

  await page.getByRole("button", { name: "Stop using it" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Stop using it" }).click();
  await expect(page.getByRole("button", { name: "Use your own address" })).toBeVisible();
  expect((await db`select 1 from outbound_sites where organization_id = ${org}`).length).toBe(0);
});
