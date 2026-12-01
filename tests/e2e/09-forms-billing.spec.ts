import { expect, test } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });
// Chrome blocks a page from loading scripts from "localhost" (local network access). Real websites load the
// embed script from the app's public address, so the check is turned off for this local test only.
test.use({ launchOptions: { executablePath: "/opt/pw-browsers/chromium", args: ["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,BlockInsecurePrivateNetworkRequests"] } });
const PW = "brand-new-password-1";

test("build a website form, embed it on another site, and submissions become leads", async ({ page, browser, request, baseURL }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/settings/forms");
  await page.getByRole("button", { name: "New form" }).click();
  await page.waitForURL(/\/settings\/forms\/[0-9a-f-]{36}$/);
  await page.getByRole("button", { name: "Add question" }).click();
  const last = page.getByRole("textbox", { name: /Question \d+ label/ }).last();
  await last.fill("How did you hear about us?");
  await page.getByRole("button", { name: "Save form" }).click();
  await expect(page.getByText("Form saved")).toBeVisible();
  const [f] = await db`select public_id from web_forms order by created_at desc limit 1`;

  // an outside website using the one-line embed
  const ctx = await browser.newContext();
  const site = await ctx.newPage();
  await site.route("http://127.0.0.1:3100/__outside-site", (r) => r.fulfill({ contentType: "text/html", body: `<html><body><h1>Ross' Washes site</h1><div data-crm-form="${f.public_id}"></div><script src="${baseURL}/embed.js" async></script></body></html>` }));
  await site.goto("http://127.0.0.1:3100/__outside-site");
  const frame = site.frameLocator("iframe");
  await frame.getByLabel("Your name").fill("Embed Visitor");
  await frame.getByLabel("Phone").fill("902-555-0177");
  await frame.getByLabel("How did you hear about us?").fill("Saw your truck");
  await frame.getByRole("button", { name: "Request my quote" }).click();
  await expect(frame.getByText(/Thanks!/)).toBeVisible();
  await ctx.close();
  const [lead] = await db`select message, utm_source from leads where display_name = 'Embed Visitor'`;
  expect(lead.message).toContain("How did you hear about us?: Saw your truck");

  // someone's own HTML form posting directly
  const r = await request.post(`/api/forms/${f.public_id}`, { form: { name: "Plain Html", email: "plain@example.com" }, maxRedirects: 0 });
  expect(r.status()).toBe(303);
  expect(r.headers().location).toMatch(/\/f\/.+\?sent=1$/);
  const [plain] = await db`select id from leads where display_name = 'Plain Html'`;
  expect(plain).toBeTruthy();

  await page.reload();
  await expect(page.getByRole("link", { name: "Plain Html" })).toBeVisible();

  // the app itself refuses to be framed; forms allow it
  const app = await request.get("/login");
  expect(app.headers()["content-security-policy"]).toContain("frame-ancestors 'self'");
  const pub = await request.get(`/f/${f.public_id}`);
  expect(pub.headers()["content-security-policy"]).toContain("frame-ancestors *");
});

test("payments & subscription settings: the platform owner's business isn't charged and uses the platform Stripe", async ({ page }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/settings/billing");
  await expect(page.getByText("This business isn't charged.")).toBeVisible();
  await expect(page.getByText("No charge")).toBeVisible();
  const [vendor] = await db`select billing_status, trial_ends_at from organizations where name = 'Island Vending'`;
  expect(vendor.billing_status).toBe("trialing");
  expect(vendor.trial_ends_at).not.toBeNull();
});
