import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

const VISITOR = "Mozilla/5.0 (X11; Linux x86_64) Chrome/140 Safari/537.36";

test("put products on sale, a visitor orders with a code, and the order shows up", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const org = await signUpAgency(page, { name: "Sal Seller", email: "sal@seller.test", password: "seller-pass-123" }, "Harbour Growth");
  await page.goto("/outbound/shop");
  await expect(page.getByText("Nothing to sell yet")).toBeVisible();
  await expect(page.getByRole("switch")).toBeDisabled();
  await shot(page, "shop-admin-empty");
  const picture = await page.screenshot({ clip: { x: 0, y: 60, width: 1200, height: 675 } });

  await page.getByRole("link", { name: "Add a product" }).first().click();
  await page.getByLabel("Name", { exact: false }).first().fill("Google listing tune-up");
  await expect(page.getByText("The price has to be at least $0.50.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Put on sale" })).toBeDisabled();
  await page.getByLabel("Price (CAD)").fill("249");
  await page.getByLabel("How many you have").fill("6");
  await page.getByLabel("In one line").fill("We fix what keeps your listing out of the top three, and show you what changed.");
  await page.getByLabel("What they get").fill("Most listings lose calls to the same few mistakes. We go through yours and fix them.\n\n# What we do\n- Pick the right categories\n- Rewrite your services so people find them\n- Add ten photos you send us\n\n# How long it takes\nFive working days from when you send the photos.");
  await page.locator('input[type="file"]').first().setInputFiles({ name: "listing.png", mimeType: "image/png", buffer: picture });
  await page.getByLabel("What's in the picture").fill("A Google listing on a phone");
  await page.getByLabel("What happens next").fill("Send your photos to **photos@harbour.test**. We start within two working days.");
  await page.getByLabel("Link to a file or page").fill("https://files.example.test/checklist.pdf");
  await page.getByLabel("Words on the button").fill("Get the photo checklist");
  await shot(page, "shop-editor");
  await page.getByRole("button", { name: "Put on sale" }).click();
  await expect(page.getByText("It's on sale")).toBeVisible();
  await expect(page.getByText("On sale. 0 sold.")).toBeVisible();

  // A few more, so the shop looks like one.
  const [{ id: cards }] = await db`insert into outbound_products (organization_id, name, slug, summary, body, price_cents, ships, live, sort_order) values (${org}, 'Review cards, box of 50', 'review-cards', 'Cards with your own QR code. Customers scan it and land on your Google reviews.', 'Printed on thick matte card.', 4900, true, true, 1) returning id`;
  await db`insert into outbound_products (organization_id, name, slug, summary, body, price_cents, stock, live, sort_order) values (${org}, 'One hour with Sal', 'one-hour', 'Bring your numbers. Leave with three things to do this month.', '', 15000, 0, true, 2)`;
  await db`update outbound_products set addon_id = ${cards}, addon_text = 'Most people who fix their listing want more reviews next.' where organization_id = ${org} and slug = 'google-listing-tune-up'`;

  await page.goto("/outbound/shop?tab=products");
  await page.getByRole("button", { name: "Change" }).click();
  const dlg = page.getByRole("dialog");
  await dlg.getByLabel("What you sell").fill("Fixed prices for the jobs we get asked for most.");
  await dlg.getByLabel("Shipping per order (CAD)").fill("9.50");
  await dlg.getByLabel("Refunds and delivery").fill("Changed your mind before we start? You get everything back. Cards are sent within three working days.");
  await shot(page, "shop-settings");
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Shop saved")).toBeVisible();
  await page.getByRole("switch").click();
  await expect(page.getByText("Your shop is open")).toBeVisible();
  await shot(page, "shop-admin-products");

  await page.getByRole("link", { name: /^Codes/ }).click();
  await page.getByRole("button", { name: "Make a code" }).click();
  await dlg.getByLabel("Code", { exact: false }).first().fill("onthehouse");
  await dlg.getByLabel("Percent", { exact: false }).last().fill("100");
  await shot(page, "shop-code");
  await dlg.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("ONTHEHOUSE")).toBeVisible();

  const [{ slug }] = await db`select slug from outbound_shops where organization_id = ${org}`;
  const ctx = await browser.newContext({ userAgent: VISITOR });
  const g = await ctx.newPage();
  await g.goto(`/shop/${slug}`);
  await expect(g.getByRole("heading", { level: 2 })).toHaveCount(3);
  await expect(g.getByText("Sold out")).toBeVisible();
  await shot(g, "shop-home");
  await g.getByRole("link", { name: "Google listing tune-up" }).click();
  await expect(g.getByRole("heading", { level: 1 })).toHaveText("Google listing tune-up");
  await expect(g.getByText("6 left")).toBeVisible();
  await expect(g.getByText("photos@harbour.test")).toBeHidden();
  await shot(g, "shop-product");
  await g.getByRole("button", { name: "Add to cart" }).click();
  await expect(g.getByRole("link", { name: "Cart (1)" })).toBeVisible();
  await g.getByRole("link", { name: "Go to your cart" }).click();
  await g.getByRole("button", { name: "Add for $49.00" }).click();
  // Something that has to be sent now asks for an address.
  await expect(g.getByLabel("Street address")).toBeVisible();
  await expect(g.getByText("$9.50")).toBeVisible();
  await shot(g, "shop-cart");
  // The server says what's missing, and nothing typed is lost.
  await g.getByLabel("Your name").fill("Rory Roofer");
  await g.getByRole("button", { name: "I have a code" }).click();
  await g.getByLabel("Code", { exact: true }).fill("nope");
  await g.getByRole("button", { name: "Use it" }).click();
  await expect(g.getByText("That code doesn't work.")).toBeVisible();
  await g.getByLabel("Code", { exact: true }).fill("on-the-house");
  await g.getByLabel("Code", { exact: true }).press("Enter");
  await expect(g.getByText("Code ONTHEHOUSE: 100% off")).toBeVisible();
  // Free, but not the shipping. Without the cards there's nothing left to pay.
  await expect(g.getByRole("button", { name: "Pay $10.93" })).toBeVisible();
  await g.getByRole("button", { name: "Remove Review cards, box of 50" }).click();
  await g.getByRole("button", { name: "Place the order" }).click();
  await expect(g.getByText("Enter a full email address, like name@business.com").first()).toBeVisible();
  await expect(g.getByLabel("Email", { exact: false }).first()).toBeFocused();
  await shot(g, "shop-cart-error");
  await g.getByLabel("Email", { exact: false }).first().fill("rory@roofer.test");
  await g.getByLabel("Business name").fill("Rory's Roofing");
  await g.getByRole("button", { name: "Place the order" }).click();
  await expect(g).toHaveURL(/\/order\//);
  await expect(g.getByRole("heading", { level: 1 })).toHaveText("Thanks, it's yours");
  await expect(g.getByText("photos@harbour.test")).toBeVisible();
  await expect(g.getByRole("link", { name: "Get the photo checklist" })).toHaveAttribute("href", "https://files.example.test/checklist.pdf");
  await shot(g, "shop-order-page");
  await expect(g.locator('meta[name="robots"]')).toHaveAttribute("content", /noindex/);
  // The cart is empty again, and one fewer is left.
  await g.goto(`/shop/${slug}/cart`);
  await expect(g.getByText("There's nothing in your cart.")).toBeVisible();
  await g.goto(`/shop/${slug}/google-listing-tune-up`);
  await expect(g.getByText("5 left")).toBeVisible();
  expect((await g.goto(`/shop/${slug}/nothing-here`))!.status()).toBe(404);
  expect((await g.goto(`/order/made-up.token`))!.status()).toBe(404);

  // A paid one that has to be sent, and one that was left.
  await db`insert into outbound_orders (organization_id, status, number, lines, currency, items_cents, discount_cents, shipping_cents, tax_cents, total_cents, name, email, phone, ship_to, expires_at, paid_at) values
    (${org}, 'paid', 2, ${db.json([{ productId: cards, name: "Review cards, box of 50", unitCents: 4900, quantity: 2, taxBps: 1500 }])}, 'CAD', 9800, 0, 950, 1613, 12363, 'Paula Plumber', 'paula@plumber.test', '9025550142', ${db.json({ line1: "12 Water St", city: "Charlottetown", region: "PE", postalCode: "C1A 1A1", country: "CA" })}, now(), now())`;
  await db`insert into outbound_orders (organization_id, status, lines, currency, items_cents, discount_cents, shipping_cents, tax_cents, total_cents, name, email, expires_at) values
    (${org}, 'left', ${db.json([{ productId: cards, name: "Review cards, box of 50", unitCents: 4900, quantity: 1, taxBps: 1500 }])}, 'CAD', 4900, 0, 950, 878, 6728, 'Lee Left', 'lee@left.test', now())`;
  await page.goto("/outbound/shop");
  await expect(page.getByText("from 2 payments in the last 30 days")).toBeVisible();
  await expect(page.getByText("1 person started to pay and didn't finish.")).toBeVisible();
  await shot(page, "shop-admin-orders");
  await page.getByRole("link", { name: "1 still to send" }).click();
  await page.getByRole("link", { name: "Paula Plumber" }).click();
  await page.getByRole("button", { name: "Mark as sent" }).click();
  await expect(page.getByText("Marked as sent")).toBeVisible();
  await shot(page, "shop-admin-order");
  await page.goto("/outbound/shop?tab=orders&q=rory");
  await page.getByRole("link", { name: "Rory Roofer" }).click();
  await expect(page.getByRole("heading", { name: "Order 1" })).toBeVisible();
  await expect(page.getByText("Their receipt didn't go out by email.", { exact: false })).toBeVisible();
  await shot(page, "shop-admin-problem");
  await page.getByRole("link", { name: "Rory Roofer" }).click();
  await expect(page.getByText("Bought Google listing tune-up")).toBeVisible();
  await ctx.close();
});

test("sell one thing right on a landing page", async ({ page, browser }) => {
  test.setTimeout(150_000);
  const org = await signUpAgency(page, { name: "Lana Lander", email: "lana@lander.test", password: "lander-pass-123" }, "Pagebright");
  await db`insert into outbound_products (organization_id, name, slug, summary, body, price_cents, live) values (${org}, 'Website check', 'website-check', 'A page of fixes in two days.', '', 9900, true)`;
  await db`insert into outbound_pages (organization_id, kind, name, slug, style, form, blocks) values (${org}, 'page', 'Website check offer', 'website-check-offer', ${db.json({ look: "color", type: "sign", accent: "#7a2e0e" })}, ${db.json({ fields: [{ id: "name1", kind: "name", label: "Your name", required: true, options: [], saveTo: "" }, { id: "mail1", kind: "email", label: "Email", required: true, options: [], saveTo: "" }], button: "Send it", consent: "", after: "thanks", thanksTitle: "Thanks", thanksBody: "", nextPageId: "", bookingId: "", url: "" })}, ${db.json([{ id: "hero1", type: "hero", heading: "Find out why your site doesn't ring the phone", sub: "Ninety-nine dollars, two days, one page of fixes.", button: "Get the check", side: "none", image: "", alt: "" }])})`;
  const [{ id }] = await db`select id from outbound_pages where organization_id = ${org}`;
  await page.goto(`/outbound/pages/${id}`);
  await page.getByRole("button", { name: "Add a section" }).click();
  await page.getByRole("menuitem", { name: "Buy", exact: true }).click();
  await page.getByLabel("Product").selectOption({ label: "Website check" });
  await page.getByLabel("Under it", { exact: true }).last().fill("We look at your site the way a homeowner does, on a phone, in a hurry.");
  await shot(page, "shop-page-editor");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByRole("button", { name: "Saved" })).toBeVisible();
  await db`update outbound_pages set live = true where id = ${id}`;

  const ctx = await browser.newContext({ userAgent: VISITOR });
  const g = await ctx.newPage();
  await g.goto("/l/website-check-offer");
  await g.getByRole("link", { name: "Get the check" }).click();
  await expect(g.getByRole("button", { name: "Pay $113.85" })).toBeVisible();
  await g.getByRole("button", { name: "One more" }).click();
  await expect(g.getByRole("button", { name: "Pay $227.70" })).toBeVisible();
  await shot(g, "shop-landing");
  await ctx.close();
});
