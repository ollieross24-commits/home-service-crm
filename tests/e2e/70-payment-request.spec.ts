import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("ask a prospect for a payment by link, they pay it, and cancel another one", async ({ page, browser, request }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Remy Request", email: "remy@request.test", password: "requests-pass-123" }, "Harbour Requests");
  await db`update organizations set phone = '9025550192', email = 'hello@request.test' where id = ${org}`;
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, email, phone, city) values (${org}, 'MacPhee Plumbing', 'Pat MacPhee', 'pat@macphee3.test', '9025550179', 'Summerside') returning id`;

  await page.goto(`/outbound/prospects/${p.id}`);
  await page.getByRole("button", { name: "Ask for a payment" }).click();
  await page.getByLabel("What it's for").fill("Deposit for your new website");
  await page.getByLabel(/^Amount/).fill("500");
  await expect(page.getByText("$575.00")).toBeVisible();
  await page.getByRole("textbox", { name: "Note", exact: true }).fill("Half of the setup we talked about. We start the week after.");
  await shot(page, "ask-dialog");
  await page.getByRole("button", { name: "Make the link" }).click();
  // Nobody wrote down why they can be messaged, so only the link can be shared.
  await expect(page.getByText(/Record why you can message them first/)).toBeVisible();
  await shot(page, "ask-send-blocked");
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy link instead" }).click();
  await expect(page.getByText("Link copied")).toBeVisible();
  const url = await page.evaluate(() => navigator.clipboard.readText());
  await expect(page.getByText(/not opened yet/)).toBeVisible();

  const ctx = await browser.newContext({ timezoneId: "America/Halifax" });
  const g = await ctx.newPage();
  const errors: string[] = [];
  g.on("pageerror", (e) => errors.push(e.message));
  const path = new URL(url).pathname;
  await g.goto(path);
  await expect(g.getByRole("heading", { name: "Deposit for your new website" })).toBeVisible();
  await expect(g.getByText("$575.00", { exact: true })).toBeVisible();
  await shot(g, "ask-public");
  await expect.poll(async () => (await db`select opened_at from outbound_pay_requests where organization_id = ${org}`)[0].opened_at, { timeout: 10_000 }).toBeTruthy();
  // The made-up key can't open Stripe's page, and that leaves nothing half done.
  await g.getByRole("button", { name: "Pay $575.00 by card" }).click();
  await expect(g.getByRole("alert").filter({ hasText: /\w/ }).first()).toBeVisible({ timeout: 30_000 });
  expect(await db`select id from outbound_orders where organization_id = ${org}`).toHaveLength(0);

  // As if they reached Stripe's page and paid there. Stripe tells Squall with a signed message.
  const [r] = await db`select * from outbound_pay_requests where organization_id = ${org}`;
  const line = [{ productId: r.id, name: r.what, unitCents: 50_000, quantity: 1, taxBps: 1500 }];
  const [o] = await db`insert into outbound_orders (organization_id, request_id, lines, currency, items_cents, tax_cents, total_cents, name, email, company, prospect_id, checkout_ref, expires_at) values (${org}, ${r.id}, ${db.json(line)}, ${r.currency}, 50000, 7500, 57500, 'Pat MacPhee', 'pat@macphee3.test', 'MacPhee Plumbing', ${p.id}, 'cs_ask_1', now() + interval '30 minutes') returning id`;
  const at = Math.floor(Date.now() / 1000);
  const event = JSON.stringify({ id: `evt_ask_${at}`, object: "event", api_version: "2025-01-01", created: at, livemode: false, type: "checkout.session.completed", data: { object: { id: "cs_ask_1", object: "checkout.session", mode: "payment", payment_status: "paid", amount_total: 57_500, currency: r.currency.toLowerCase(), payment_intent: "pi_ask_1", customer: null, metadata: { organization_id: org, order_id: o.id, tip_cents: "0" } } } });
  const hook = (sig: string) => request.post("/api/webhooks/stripe", { data: event, headers: { "content-type": "application/json", "stripe-signature": `t=${at},v1=${sig}` } });
  expect((await hook("0".repeat(64))).status()).toBe(400);
  expect((await db`select status from outbound_pay_requests where id = ${r.id}`)[0].status).toBe("open");
  expect((await hook(createHmac("sha256", "whsec_e2e_made_up").update(`${at}.${event}`).digest("hex"))).ok()).toBe(true);
  await g.goto(path);
  await expect(g.getByText(/^Paid on /)).toBeVisible();
  await shot(g, "ask-paid");

  await page.goto(`/outbound/prospects/${p.id}`);
  await expect(page.getByText(/^Paid \w+ \d+, order 1$/)).toBeVisible();
  await page.getByRole("link", { name: "Deposit for your new website", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Order 1" })).toBeVisible();
  const receipt = await page.getByRole("link", { name: "See their page" }).getAttribute("href");
  await g.goto(new URL(receipt!).pathname);
  await expect(g.getByRole("heading", { name: "Thanks, that's paid" })).toBeVisible();
  await shot(g, "ask-receipt");

  // Another one, sent by email this time, and then taken back.
  await db`update outbound_prospects set consent_basis = 'express', consent_at = now() where id = ${p.id}`;
  await page.goto(`/outbound/prospects/${p.id}`);
  await page.getByRole("button", { name: "Ask for a payment" }).click();
  await page.getByLabel("What it's for").fill("Photos of your crew");
  await page.getByLabel(/^Amount/).fill("120.50");
  await page.getByRole("checkbox", { name: /tax/ }).click();
  await page.getByRole("button", { name: "Make the link" }).click();
  await expect(page.getByRole("dialog").getByLabel("Message", { exact: true })).toHaveValue(/pay \$120\.50 for: Photos of your crew/);
  await shot(page, "ask-send");
  await page.keyboard.press("Escape");
  await page.getByText("Photos of your crew", { exact: true }).scrollIntoViewIfNeeded();
  await shot(page, "ask-card");
  await page.goto("/outbound/shop?tab=requests");
  await expect(page.getByText(/still to be paid from 1 request/)).toBeVisible();
  await shot(page, "ask-shop");
  const [second] = await db`select id from outbound_pay_requests where organization_id = ${org} and status = 'open'`;
  expect(second).toBeTruthy();
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "More for Photos of your crew" }).click();
  await page.getByRole("menuitem", { name: "Cancel it" }).click();
  await expect(page.getByText("The link can't be paid any more")).toBeVisible();
  await expect(page.getByText("Canceled", { exact: true })).toBeVisible();
  expect(errors).toEqual([]);
  await ctx.close();
});
