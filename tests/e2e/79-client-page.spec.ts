import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF");

test("give a client one private page, share a file on it, and replace the link", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Cleo Client", email: "cleo@clientpage.test", password: "clientpage-pass-123" }, "Harbour Growth");
  const [o] = await db`update organizations set phone = '9025550192', email = 'hello@clientpage.test', address_line1 = '1 Water St', city = 'Summerside' where id = ${org} returning slug, currency`;
  const [{ id: owner }] = await db`select id from "user" where email = 'cleo@clientpage.test'`;
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, email, phone, city, stage, owner_id) values (${org}, 'MacPhee Plumbing', 'Pat MacPhee', 'pat@macphee9.test', '9025550179', 'Summerside', 'won', ${owner}) returning id`;
  const [cold] = await db`insert into outbound_prospects (organization_id, company) values (${org}, 'Cold Lead Ltd') returning id`;
  await page.goto(`/outbound/prospects/${cold.id}`);
  await expect(page.getByRole("heading", { name: "Cold Lead Ltd" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Client page" })).toHaveCount(0);

  // Nothing on it yet.
  await page.goto(`/outbound/prospects/${p.id}`);
  await expect(page.getByText(/They haven't opened it yet/)).toBeVisible();
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await page.getByRole("button", { name: "Copy link", exact: true }).click();
  await expect(page.getByText("Link copied")).toBeVisible();
  const first = new URL(await page.evaluate(() => navigator.clipboard.readText())).pathname;
  const ctx = await browser.newContext({ timezoneId: "America/Halifax" });
  const g = await ctx.newPage();
  const errors: string[] = [];
  g.on("pageerror", (e) => errors.push(e.message));
  await g.goto(first);
  await expect(g.getByRole("heading", { level: 1, name: "MacPhee Plumbing" })).toBeVisible();
  await expect(g.getByText(/show up here as you get them/)).toBeVisible();
  await shot(g, "client-empty");

  const body = { sections: [], items: [{ id: "site1", name: "Website", details: "", quantity: 1, cents: 250_000, monthly: false, optional: false }], taxBps: 0, taxName: "", months: 0, terms: "" };
  await db`insert into outbound_proposals (organization_id, number, prospect_id, company, title, body, status, sent_at, closed_at, valid_until) values
    (${org}, 1, ${p.id}, 'MacPhee Plumbing', 'New website and local search', ${db.json(body)}, 'signed', now() - interval '40 days', now() - interval '38 days', null),
    (${org}, 2, ${p.id}, 'MacPhee Plumbing', 'Google ads for the heating season', ${db.json(body)}, 'sent', now() - interval '1 day', null, current_date + 14),
    (${org}, 3, ${p.id}, 'MacPhee Plumbing', 'Not ready to show', ${db.json(body)}, 'draft', null, null, null)`;
  await db`insert into outbound_pay_requests (organization_id, prospect_id, what, currency, amount_cents, total_cents, sent_at) values (${org}, ${p.id}, 'Photo day at your shop', ${o.currency}, 45000, 45000, now())`;
  const line = [{ productId: "", name: "Care plan", unitCents: 9900, quantity: 1, taxBps: null }];
  const order = async (n: number, days: number, name = "Care plan") => (await db`insert into outbound_orders (organization_id, number, status, lines, currency, items_cents, total_cents, name, email, prospect_id, expires_at, paid_at) values (${org}, ${n}, 'paid', ${db.json([{ ...line[0], name }])}, ${o.currency}, 9900, 9900, 'Pat MacPhee', 'pat@macphee9.test', ${p.id}, now(), now() - ${`${days} days`}::interval) returning id`)[0];
  const start = await order(11, 35);
  await order(12, 5);
  await db`insert into outbound_subscriptions (organization_id, order_id, prospect_id, line, every, currency, items_cents, total_cents, provider_ref, paid_until, paid_count) values (${org}, ${start.id}, ${p.id}, ${db.json(line[0])}, 'month', ${o.currency}, 9900, 9900, 'sub_client_1', now() + interval '25 days', 2)`;
  await db`insert into outbound_bookings (organization_id, prospect_id, host_id, title, starts_at, ends_at, how, guest_timezone) values (${org}, ${p.id}, ${owner}, 'Monthly check-in', date_trunc('hour', now()) + interval '6 days', date_trunc('hour', now()) + interval '6 days 30 minutes', 'video', 'America/Halifax')`;

  // A file only shows once it's shared.
  await page.locator('input[type=file][aria-label="Add files"]').setInputFiles([{ name: "Brand guide.pdf", mimeType: "application/pdf", buffer: PDF }, { name: "Our own notes.pdf", mimeType: "application/pdf", buffer: PDF }]);
  await expect(page.getByRole("link", { name: "Our own notes.pdf" })).toBeVisible();
  await page.getByRole("button", { name: "More for Brand guide.pdf" }).click();
  await page.getByRole("menuitem", { name: "Share on their client page" }).click();
  await expect(page.getByText("On their page", { exact: true })).toBeVisible();

  await g.reload();
  const wait = g.getByRole("region", { name: "Waiting for you" });
  await expect(wait.getByRole("listitem")).toHaveCount(2);
  await expect(wait.getByRole("link", { name: "Pay: Photo day at your shop" })).toBeVisible();
  await expect(wait.getByRole("link", { name: "Read it: Google ads for the heating season" })).toBeVisible();
  await expect(g.getByText("Not ready to show")).toHaveCount(0);
  await expect(g.getByText("Our own notes.pdf")).toHaveCount(0);
  await expect(g.getByText("Cleo Client looks after you at Harbour Growth.")).toBeVisible();
  await shot(g, "client-page");
  const file = g.getByRole("link", { name: /Brand guide\.pdf/ });
  const at = await file.getAttribute("href");
  const got = await g.request.get(at!);
  expect([got.status(), got.headers()["content-type"], got.headers()["cache-control"]]).toEqual([200, "application/pdf", "private, no-store"]);
  await expect.poll(async () => (await db`select title from outbound_activity where prospect_id = ${p.id} and kind = 'portal' and title like 'Opened%'`).length, { timeout: 10_000 }).toBe(1);
  await wait.getByRole("link", { name: "Pay: Photo day at your shop" }).click();
  await expect(g.getByRole("heading", { name: "Photo day at your shop" })).toBeVisible();

  // An address a visitor typed has to be looked at before the link goes there.
  await db`update outbound_prospects set email = 'pat.new@macphee9.test' where id = ${p.id}`;
  await page.reload();
  await expect(page.getByText(/^They opened it|They opened it/)).toBeVisible();
  await expect(page.getByText(/typed pat\.new@macphee9\.test into one of your public pages/)).toBeVisible();
  await page.getByRole("heading", { name: "Client page" }).scrollIntoViewIfNeeded();
  await shot(page, "client-card");
  await page.getByRole("button", { name: "Send the link" }).click();
  await expect(page.getByText(/Say that this email address is theirs first/)).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Yes, it's theirs" }).click();
  await expect(page.getByText(/into one of your public pages/)).toHaveCount(0);
  await db`update outbound_prospects set consent_basis = 'customer', consent_note = 'Client', consent_at = now() where id = ${p.id}`;
  await page.reload();
  await page.getByRole("button", { name: "Send the link" }).click();
  await expect(page.getByRole("dialog").getByLabel("Message", { exact: true })).toHaveValue(/\[Open your page\]\(\{\{portal_link\}\}\)/);
  await shot(page, "client-send");
  await page.keyboard.press("Escape");

  // A new link ends the old one, and the old one says so.
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "More for the client page" }).click();
  await shot(page, "client-menu");
  await page.getByRole("menuitem", { name: "Replace the link" }).click();
  await expect(page.getByText("The old link stopped. Send them the new one")).toBeVisible();
  await g.goto(first);
  await expect(g.getByRole("heading", { name: "This link doesn't work any more" })).toBeVisible();
  await expect(g.getByText("MacPhee Plumbing")).toHaveCount(0);
  expect((await g.request.get(at!)).status()).toBe(404);
  await g.getByLabel("Your email").fill("pat");
  await g.getByRole("button", { name: "Email me the link" }).click();
  await expect(g.getByText(/Enter a full email address/)).toBeVisible();
  await shot(g, "client-gone");
  await g.getByLabel("Your email").fill("pat@macphee9.test");
  await g.getByRole("button", { name: "Email me the link" }).click();
  await expect(g.getByRole("status")).toContainText("pat@macphee9.test");
  await shot(g, "client-asked");

  await page.getByRole("button", { name: "More for the client page" }).click();
  await page.getByRole("menuitem", { name: "Turn it off" }).click();
  await expect(page.getByText(/It's off\. Their link only shows how to reach you/)).toBeVisible();
  await g.goto(first);
  await expect(g.getByText(/Harbour Growth closed this page/)).toBeVisible();
  await expect(g.getByRole("button", { name: "Email me the link" })).toHaveCount(0);

  await g.goto(`/client/find/${o.slug}`);
  await expect(g.getByRole("heading", { name: "Find your page" })).toBeVisible();
  await shot(g, "client-find");
  expect(errors).toEqual([]);
  await ctx.close();
});
