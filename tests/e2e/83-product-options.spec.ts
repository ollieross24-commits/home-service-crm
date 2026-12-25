import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

const VISITOR = "Mozilla/5.0 (X11; Linux x86_64) Chrome/140 Safari/537.36";

test("a shirt in sizes and colors, and cards by the box: set up, picked, ordered", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const org = await signUpAgency(page, { name: "Vera Variant", email: "vera@variant.test", password: "variant-pass-123" }, "Harbour Growth");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));

  await page.goto("/outbound/shop/new");
  await page.getByLabel("Name", { exact: false }).first().fill("Crew shirt");
  await page.getByLabel("In one line").fill("Heavy cotton with your logo on the chest.");
  await page.getByLabel("Price (CAD)").fill("28");
  await page.getByRole("button", { name: "Add an option" }).click();
  await expect(page.getByLabel("What they pick")).toBeFocused();
  await expect(page.getByText("Name each option, like Size.")).toBeVisible();
  await page.keyboard.type("Size");
  await page.getByLabel("Size, choice 1").fill("Medium");
  await page.getByLabel("Size, choice 2").fill("Large");
  await page.getByLabel("Size, choice 2").press("Enter");
  await expect(page.getByLabel("Size, choice 3")).toBeFocused();
  await page.keyboard.type("Extra large");
  await expect(page.getByLabel("Price of Large")).toHaveValue("28");
  await page.getByLabel("Price of Extra large").fill("32");
  await page.getByRole("button", { name: "Add another option" }).click();
  await page.keyboard.type("Color");
  await page.getByLabel("Color, choice 1").fill("Black");
  await page.getByLabel("Color, choice 2").fill("Safety orange");
  // The higher price went along to both colors.
  await expect(page.getByLabel("Price of Extra large, Safety orange")).toHaveValue("32");
  await page.getByLabel("How many you have of Medium, Black").fill("0");
  await page.getByLabel("How many you have of Large, Black").fill("3");
  await page.getByRole("checkbox", { name: "Sell Extra large, Safety orange" }).click();
  await shot(page, "po-editor");
  await page.getByRole("button", { name: "Put on sale" }).click();
  await expect(page.getByText("It's on sale")).toBeVisible();
  await page.waitForURL(/shop\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  await expect(page.getByLabel("Price of Extra large, Black")).toHaveValue("32.00");
  // A new word for a size keeps its price and stock.
  await page.getByLabel("Size, choice 3").fill("XL");
  await expect(page.getByLabel("Price of XL, Black")).toHaveValue("32.00");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("How many you have of Large, Black")).toHaveValue("3");
  await expect(page.getByLabel("Price of XL, Black")).toHaveValue("32.00");
  await expect(page.getByRole("checkbox", { name: "Sell XL, Safety orange" })).not.toBeChecked();

  const [shirt] = await db`select id, slug from outbound_products where organization_id = ${org}`;
  const box = (id: string, values: string[], priceCents: number, stock: number | null) => ({ id, values, priceCents, stock, on: true });
  const [cards] = await db`insert into outbound_products (organization_id, name, slug, summary, body, price_cents, ships, live, sort_order, options, choices, addon_id, addon_text) values (${org}, 'Review cards', 'review-cards', 'Cards with your own QR code. Customers scan and leave a review.', '', 4900, true, true, 1, ${db.json([{ name: "How many", values: ["50 cards", "100 cards", "250 cards"] }])}, ${db.json([box("cards050", ["50 cards"], 4900, null), box("cards100", ["100 cards"], 7900, null), box("cards250", ["250 cards"], 14900, 0)])}, ${shirt.id}, 'Crews that wear them get asked for cards more.') returning id`;
  await db`update outbound_shops set live = true where organization_id = ${org}`;
  const [{ slug }] = await db`select slug from outbound_shops where organization_id = ${org}`;
  await page.goto("/outbound/shop?tab=products");
  await expect(page.getByText("5 choices")).toBeVisible();
  await shot(page, "po-list");

  const ctx = await browser.newContext({ userAgent: VISITOR });
  const g = await ctx.newPage();
  g.on("pageerror", (e) => errors.push(e.message));
  await g.goto(`/shop/${slug}`);
  await expect(g.getByText("From $28.00")).toBeVisible();
  await expect(g.getByText("From $49.00")).toBeVisible();
  await shot(g, "po-shop");
  await g.getByRole("link", { name: "Crew shirt" }).click();
  // Starts at the first one that isn't sold out.
  await expect(g.getByRole("radio", { name: "Medium" })).toBeChecked();
  await expect(g.getByRole("radio", { name: "Safety orange" })).toBeChecked();
  await g.getByRole("radio", { name: /^Black/ }).check();
  await expect(g.getByText("Sold out", { exact: true })).toBeVisible();
  await expect(g.getByRole("button", { name: "Buy now" })).toHaveCount(0);
  await shot(g, "po-soldout");
  await g.getByRole("radio", { name: "Large", exact: true }).check();
  await expect(g.getByText("3 left")).toBeVisible();
  await g.getByRole("radio", { name: "XL", exact: true }).check();
  await expect(g.getByText("$32.00")).toBeVisible();
  // There's no orange XL, so pressing orange goes back to a size that has one.
  await g.getByRole("radio", { name: "Safety orange" }).check();
  await expect(g.getByRole("radio", { name: "XL", exact: true })).not.toBeChecked();
  await g.getByRole("radio", { name: "Large", exact: true }).check();
  await g.getByRole("radio", { name: /^Black/ }).check();
  for (let i = 0; i < 5; i++) await g.getByRole("button", { name: "One more" }).click({ force: true, timeout: 1000 }).catch(() => {});
  await expect(g.getByRole("group", { name: "How many of Crew shirt" })).toContainText("3");
  await shot(g, "po-product");
  await g.getByRole("button", { name: "Add to cart" }).click();
  await g.getByRole("radio", { name: "Safety orange" }).check();
  await g.getByRole("button", { name: "Add to cart" }).click();
  await expect(g.getByRole("link", { name: "Cart (4)" })).toBeVisible();
  await g.goto(`/shop/${slug}/review-cards`);
  await g.getByRole("radio", { name: /250 cards/ }).check();
  await expect(g.getByText("Sold out", { exact: true }).last()).toBeVisible();
  await g.getByRole("radio", { name: /100 cards/ }).check();
  await expect(g.getByText("$79.00").first()).toBeVisible();
  await shot(g, "po-cards");
  await g.getByRole("button", { name: "Buy now" }).click();
  // Three lines: two shirts apart from each other, and the cards.
  await expect(g.getByText("Large, Black")).toBeVisible();
  await expect(g.getByText("Large, Safety orange")).toBeVisible();
  await expect(g.getByText("100 cards")).toBeVisible();
  // (3 + 1) × 28 + 79 = 191, and 15% tax.
  await expect(g.getByRole("button", { name: "Pay $219.65" })).toBeVisible();
  await shot(g, "po-cart");
  await g.getByRole("button", { name: "Remove Crew shirt (Large, Safety orange)" }).click();
  await expect(g.getByRole("button", { name: "Pay $187.45" })).toBeVisible();

  // Free with a code, so the whole way can be walked without Stripe.
  await db`insert into outbound_coupons (organization_id, code, percent) values (${org}, 'CREW', 100)`;
  await g.getByRole("button", { name: "I have a code" }).click();
  await g.getByLabel("Code", { exact: true }).fill("crew");
  await g.getByRole("button", { name: "Use it" }).click();
  await g.getByLabel("Your name").fill("Rory Roofer");
  await g.getByLabel("Email", { exact: false }).first().fill("rory@roofer.test");
  await g.getByLabel("Street address").fill("1 Main St");
  await g.getByLabel("City").fill("Summerside");
  await g.getByLabel("Province").fill("PE");
  await g.getByLabel("Postal code").fill("C1N 1A1");
  await g.getByRole("button", { name: "Place the order" }).click();
  await expect(g).toHaveURL(/\/order\//);
  await expect(g.getByText("3 × Crew shirt (Large, Black)")).toBeVisible();
  await expect(g.getByText("Review cards (100 cards)")).toBeVisible();
  await shot(g, "po-order");
  const [after] = await db`select choices from outbound_products where id = ${shirt.id}`;
  expect(after.choices.map((c: { stock: number | null }) => c.stock)).toEqual([0, null, 0, null, null, null]);

  // On a landing page, with the shirt offered next to the cards.
  await db`insert into outbound_pages (organization_id, kind, name, slug, style, form, blocks, live) values (${org}, 'page', 'Cards', 'cards-offer', ${db.json({ look: "light", type: "plain", accent: "#7a2e0e" })}, ${db.json({ title: "", button: "Send", fields: [], thanks: "" })}, ${db.json([{ id: "b1", type: "buy", heading: "Get your cards", body: "Printed here and sent in three days.", productId: cards.id }])}, true)`;
  await g.goto("/l/cards-offer");
  await expect(g.getByRole("button", { name: "Pay $56.35" })).toBeVisible();
  await g.getByRole("radio", { name: /100 cards/ }).check();
  await expect(g.getByRole("button", { name: "Pay $90.85" })).toBeVisible();
  await g.getByRole("radio", { name: "XL", exact: true }).check();
  await g.getByRole("button", { name: "Add for $32.00" }).click();
  await expect(g.getByRole("button", { name: "Pay $127.65" })).toBeVisible();
  // What the page is for stays. Only what came with it can be taken out.
  await expect(g.getByRole("button", { name: /^Remove/ })).toHaveCount(1);
  await shot(g, "po-landing");
  expect(errors).toEqual([]);
  await ctx.close();
});
