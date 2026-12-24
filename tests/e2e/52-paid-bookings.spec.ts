import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("charge for a meeting: the price is shown, the form asks for the money, and a cancel says what happens to it", async ({ page, browser }) => {
  test.setTimeout(200_000);
  const org = await signUpAgency(page, { name: "Petra Price", email: "petra@price.test", password: "price-pass-1234" }, "Harbour Growth");
  await page.goto("/outbound/bookings");
  await page.getByRole("button", { name: "New booking page" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Name", { exact: false }).first().fill("One-hour strategy session");
  await form.getByLabel("What it's about").fill("Bring last month's numbers. You leave with three things to do, in order.");
  await form.getByLabel("Minutes", { exact: true }).fill("60");
  await form.getByLabel("Price (CAD)").fill("0.20");
  await expect(form.getByText("Enter at least 0.50, or leave it empty")).toBeVisible();
  await expect(form.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await form.getByLabel("Price (CAD)").fill("150");
  await form.getByLabel("If they cancel").fill("Cancel a day before and you get everything back. After that we keep half.");
  await form.getByLabel("If they cancel").scrollIntoViewIfNeeded();
  await shot(page, "paid-type");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("$150.00 plus tax.")).toBeVisible();
  const [t] = await db`select id, slug, host_ids from outbound_booking_types where organization_id = ${org}`;

  const ctx = await browser.newContext({ timezoneId: "America/Toronto" });
  const g = await ctx.newPage();
  await g.goto(`/b/${t.slug}`);
  await expect(g.getByText("$150.00")).toBeVisible();
  await g.getByRole("group", { name: "Free times" }).getByRole("button").first().click();
  await shot(g, "paid-times");
  await g.getByRole("button", { name: /^Continue with/ }).click();
  await g.getByLabel(/Your name/).fill("Rory Roofer");
  await g.getByLabel("Business name").fill("Rory's Roofing");
  await g.getByLabel(/^Phone/).fill("902 555 0142");
  await expect(g.getByText("If you cancel")).toBeVisible();
  // The server says what's missing, and what was typed stays.
  await g.getByRole("button", { name: "Pay $172.50" }).click();
  await expect(g.getByLabel(/Your name/)).toHaveValue("Rory Roofer");
  await expect(g.getByText("$22.50")).toBeVisible();
  await shot(g, "paid-form");
  await g.getByLabel(/^Email/).fill("rory@roofer.test");
  // Stripe can't be reached with made-up keys. Nothing is kept, and they're told.
  await g.getByRole("button", { name: "Pay $172.50" }).click();
  await expect(g.getByText("Something went wrong. Nothing was saved.")).toBeVisible({ timeout: 40_000 });
  await expect(g.getByLabel(/^Email/)).toHaveValue("rory@roofer.test");
  expect((await db`select count(*)::int as n from outbound_orders where organization_id = ${org}`)[0].n).toBe(0);
  expect((await db`select count(*)::int as n from outbound_bookings where organization_id = ${org} and status <> 'lapsed'`)[0].n).toBe(0);

  // The same booking, as if Stripe had said yes.
  const [p] = await db`select id from outbound_prospects where organization_id = ${org}`;
  const at = new Date(Math.ceil(Date.now() / 86400_000) * 86400_000 + 2 * 86400_000 + 15 * 3600_000);
  const [b] = await db`insert into outbound_bookings (organization_id, type_id, prospect_id, host_id, title, starts_at, ends_at, how, guest_timezone, guest_phone, source) values (${org}, ${t.id}, ${p.id}, ${t.host_ids[0]}, 'One-hour strategy session', ${at}, ${new Date(at.getTime() + 3600_000)}, 'phone', 'America/Toronto', '9025550142', 'page') returning id`;
  const line = { productId: t.id, name: "One-hour strategy session", unitCents: 15000, quantity: 1, taxBps: 1500, meeting: { at: at.toISOString(), terms: "Cancel a day before and you get everything back. After that we keep half." } };
  await db`insert into outbound_orders (organization_id, status, number, lines, currency, items_cents, tax_cents, total_cents, name, email, phone, prospect_id, booking_id, expires_at, paid_at) values (${org}, 'paid', 1, ${db.json([line])}, 'CAD', 15000, 2250, 17250, 'Rory Roofer', 'rory@roofer.test', '9025550142', ${p.id}, ${b.id}, now(), now())`;
  await page.reload();
  await expect(page.getByText(/Paid \$172\.50/)).toBeVisible();
  await shot(page, "paid-list");
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await expect(page.getByRole("dialog").getByText(/They paid \$172\.50\. Canceling doesn't give the money back/)).toBeVisible();
  await shot(page, "paid-cancel-team");
  await page.getByRole("dialog").getByRole("link", { name: "their order" }).click();
  await expect(page.getByRole("heading", { name: "Order 1" })).toBeVisible();
  await expect(page.getByText(/^Booked for/)).toBeVisible();
  await shot(page, "paid-order");

  // The order's own link leads to the meeting.
  const link = await page.getByRole("link", { name: "See their page" }).getAttribute("href");
  await g.goto(new URL(link!, "http://localhost:3100").pathname);
  await expect(g).toHaveURL(/\/b\/m\//);
  await expect(g.getByRole("heading", { name: "You're booked" })).toBeVisible();
  await expect(g.getByText("You paid $172.50.")).toBeVisible();
  await g.getByRole("button", { name: "Cancel it" }).click();
  await expect(g.getByText(/After that we keep half/)).toBeVisible();
  await shot(g, "paid-meeting");
  await g.getByRole("button", { name: "Cancel the meeting" }).click();
  await expect(g.getByRole("heading", { name: "This meeting is canceled" })).toBeVisible();
  const [n] = await db`select body from notifications where organization_id = ${org} order by created_at desc limit 1`;
  expect(n.body).toMatch(/They paid \$172\.50 \(order 1\)/);
  await ctx.close();
});
