import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

const VISITOR = "Mozilla/5.0 (X11; Linux x86_64) Chrome/140 Safari/537.36";
const DAY = 86400_000;

test("sell something that's paid every month, and see who pays", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const org = await signUpAgency(page, { name: "Moe Monthly", email: "moe@monthly.test", password: "monthly-pass-123" }, "Northside Growth");
  await db`insert into outbound_products (organization_id, name, slug, summary, body, price_cents, live, sort_order) values (${org}, 'Website build', 'website-build', 'Five pages, live in two weeks.', '', 90000, true, 2)`;
  await db`insert into outbound_products (organization_id, name, slug, summary, body, price_cents, every, payments, live, sort_order) values (${org}, 'Website build, in parts', 'website-parts', 'The same five pages, paid over half a year.', '', 16000, 'month', 6, true, 3)`;

  await page.goto("/outbound/shop/new");
  await page.getByLabel("Name", { exact: false }).first().fill("Review care");
  await page.getByLabel("Price (CAD)").fill("120");
  await page.getByLabel("They pay").selectOption("month");
  await expect(page.getByText("Empty means until they stop.", { exact: false })).toBeVisible();
  await page.getByLabel("Number of payments").fill("6");
  await expect(page.getByText("$720.00 in all.", { exact: false })).toBeVisible();
  await page.getByLabel("Number of payments").fill("");
  await page.getByLabel("In one line").fill("We ask every customer for a review and answer each one within a day.");
  await page.getByLabel("What happens next").fill("We'll call you this week to set it up.");
  await shot(page, "subs-editor");
  await page.getByRole("button", { name: "Put on sale" }).click();
  await expect(page.getByText("It's on sale")).toBeVisible();
  await page.goto("/outbound/shop?tab=products");
  await expect(page.getByText("every month", { exact: true })).toBeVisible();
  await shot(page, "subs-admin-products");

  await db`update outbound_shops set live = true where organization_id = ${org}`;
  const [{ slug }] = await db`select slug from outbound_shops where organization_id = ${org}`;
  const ctx = await browser.newContext({ userAgent: VISITOR });
  const g = await ctx.newPage();
  await g.goto(`/shop/${slug}`);
  await expect(g.getByText("a month, 6 payments", { exact: false }).first()).toBeVisible();
  await shot(g, "subs-shop");
  await g.getByRole("link", { name: "Review care" }).click();
  await expect(g.getByText("every month", { exact: false }).first()).toBeVisible();
  await shot(g, "subs-product");
  await g.getByRole("button", { name: "Add to cart" }).click();
  await g.goto(`/shop/${slug}/website-build`);
  await g.getByRole("button", { name: "Add to cart" }).click();
  await g.getByRole("link", { name: "Go to your cart" }).click();
  await expect(g.getByText("Total today")).toBeVisible();
  await expect(g.getByText("Then $138.00 every month until you stop", { exact: false })).toBeVisible();
  await expect(g.getByRole("button", { name: "Pay $1,173.00" })).toBeVisible();
  await shot(g, "subs-cart");

  // People who already pay. Stripe isn't here, so what it would have said is written down directly.
  const [{ id: care }] = await db`select id from outbound_products where organization_id = ${org} and name = 'Review care'`;
  const [{ id: parts }] = await db`select id from outbound_products where organization_id = ${org} and slug = 'website-parts'`;
  const add = async (n: number, name: string, o: { status?: string; stopping?: boolean; every?: string; cents?: number; payments?: number; count?: number; due?: number; what?: string; product?: string }) => {
    const items = o.cents ?? 12000;
    const total = Math.round(items * 1.15);
    const line = { productId: o.product ?? care, name: o.what ?? "Review care", unitCents: items, quantity: 1, taxBps: 1500, every: o.every ?? "month", payments: o.payments ?? null };
    const [{ id }] = await db`insert into outbound_orders (organization_id, status, number, lines, currency, items_cents, discount_cents, shipping_cents, tax_cents, total_cents, name, email, expires_at, paid_at) values (${org}, 'paid', ${n}, ${db.json([line])}, 'CAD', ${items}, 0, 0, ${total - items}, ${total}, ${name}, ${`p${n}@buyer.test`}, now(), now()) returning id`;
    const [{ id: sub }] = await db`insert into outbound_subscriptions (organization_id, order_id, line, every, payments, currency, items_cents, total_cents, status, stopping, paid_count, paid_until, ended_at, provider_ref, provider_customer_ref) values (${org}, ${id}, ${db.json(line)}, ${line.every}, ${line.payments}, 'CAD', ${items}, ${total}, ${o.status ?? "active"}, ${o.stopping ?? false}, ${o.count ?? 1}, ${new Date(Date.now() + (o.due ?? 12) * DAY)}, ${o.status === "ended" ? new Date() : null}, ${`sub_e2e_${id}`}, 'cus_e2e') returning id`;
    await db`update outbound_orders set subscription_id = ${sub} where id = ${id}`;
    return id as string;
  };
  const orders = {
    active: await add(1, "Rory Roofer", { count: 4 }),
    late: await add(2, "Paula Plumber", { status: "late", due: -2, count: 3 }),
    stopping: await add(3, "Ellen Electric", { stopping: true, due: 20 }),
    parts: await add(4, "Gus Gutter", { payments: 6, count: 2, cents: 16000, what: "Website build, in parts", product: parts }),
    paidoff: await add(5, "Dana Deck", { payments: 6, count: 6, cents: 16000, what: "Website build, in parts", product: parts, status: "ended" }),
    ended: await add(6, "Hal Heating", { status: "ended", due: -30 }),
    yearly: await add(7, "Tess Tree Care", { every: "year", cents: 60000, what: "Website hosting", due: 200 }),
  };

  await page.goto("/outbound/shop?tab=subscriptions");
  await expect(page.getByRole("row")).toHaveCount(8);
  await expect(page.getByText("Payment failed").filter({ visible: true })).toHaveCount(1);
  await shot(page, "subs-admin");
  await page.getByRole("button", { name: "More for Rory Roofer" }).click();
  await page.getByRole("menuitem", { name: "Stop it" }).click();
  await expect(page.getByRole("dialog").getByRole("button", { name: "Stop it now" })).toBeVisible();
  await shot(page, "subs-admin-stop");
  await page.getByRole("dialog").getByRole("button", { name: "Keep it" }).click();

  const urls: Record<string, string> = {};
  for (const [k, id] of Object.entries(orders)) {
    await page.goto(`/outbound/shop/orders/${id}`);
    urls[k] = (await page.locator('a[href*="/order/"]').first().getAttribute("href"))!;
    if (k === "late") await shot(page, "subs-admin-order");
  }
  const words: Record<string, string> = { active: "Change your card", late: "didn't go through", stopping: "Keep it after all", parts: "2 of 6 payments", paidoff: "All 6 payments are made", ended: "There are no more payments", yearly: "every year" };
  for (const [k, w] of Object.entries(words)) {
    await g.goto(urls[k]);
    await expect(g.getByText(w, { exact: false }).first()).toBeVisible();
    await shot(g, `subs-order-${k}`);
  }
  // A price in parts can't be stopped halfway, and what ended isn't handed out.
  await g.goto(urls.parts);
  await expect(g.getByRole("button", { name: "Stop it" })).toHaveCount(0);
  await g.goto(urls.ended);
  await expect(g.getByText("We'll call you this week")).toHaveCount(0);
  await g.goto(urls.active);
  await g.getByRole("button", { name: "Stop it" }).click();
  await expect(g.getByText("You keep it until", { exact: false })).toBeVisible();
  await shot(g, "subs-order-stop");
  await ctx.close();
});
