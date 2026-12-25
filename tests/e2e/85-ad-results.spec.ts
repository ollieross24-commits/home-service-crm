import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

type Sent = { path: string; body: { access_token: string; test_event_code?: string; data: { event_name: string; user_data: { fbc: string } }[] } };
const meta: Sent[] = [];
let refuse = false;
let server: Server;
test.beforeAll(() => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const body = JSON.parse(raw);
      meta.push({ path: req.url ?? "", body });
      res.statusCode = refuse ? 400 : 200;
      res.setHeader("content-type", "application/json");
      res.end(JSON.stringify(refuse ? { error: { code: 190, message: "expired" } } : { events_received: body.data.length }));
    });
  }).listen(3198);
});
test.afterAll(() => void server.close());

test("an ad click turns into a lead, and Google and Meta hear about it", async ({ page, browser }, info) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Addy Vert", email: "addy@ads.test", password: "ads-pass-123456" }, "Ads Agency");
  await page.goto("/outbound/ads");
  await expect(page.getByText("Nothing in this time")).toBeVisible();
  await shot(page, "ads-empty");

  const field = (id: string, kind: string, label: string) => ({ id, kind, label, required: true, options: [], saveTo: "" });
  await db`insert into outbound_pages (organization_id, kind, name, slug, live, style, form) values (${org}, 'form', 'Free review', 'ads-review', true, ${db.json({ look: "light", type: "slab", accent: "#0f5e6b" })}, ${db.json({ fields: [field("name1", "name", "Your name"), field("mail1", "email", "Email")], button: "Send it", consent: "", after: "thanks", thanksTitle: "Thanks", thanksBody: "", nextPageId: "", bookingId: "", url: "" })})`;
  for (const [mark, name] of [["gclid=Google-click-12345", "Gina Google"], ["fbclid=Facebook-click-12345", "Fay Facebook"]]) {
    const ctx = await browser.newContext({ baseURL: info.project.use.baseURL });
    const visitor = await ctx.newPage();
    await visitor.goto(`/l/ads-review?utm_source=ad&${mark}`);
    // The mark is kept for the next page they open in the same tab.
    await expect.poll(() => visitor.evaluate(() => sessionStorage.getItem("squall-ad"))).toContain("click-12345");
    await visitor.goto("/l/ads-review");
    await visitor.getByLabel("Your name").fill(name);
    await visitor.getByLabel("Email").fill(`${name.split(" ")[0].toLowerCase()}@visitor.test`);
    await visitor.getByRole("button", { name: "Send it" }).click();
    await expect(visitor.getByText("Thanks", { exact: true })).toBeVisible();
    await ctx.close();
  }
  await expect.poll(async () => (await db`select kind, click_id from outbound_ad_clicks where organization_id = ${org} order by kind`).map((r) => r.click_id)).toEqual(["Facebook-click-12345", "Google-click-12345"]);
  // Some more, so the numbers look like a real month.
  await db`insert into outbound_ad_results (organization_id, prospect_id, ad_click_id, site, goal, ref, value_cents, happened_at)
    select c.organization_id, c.prospect_id, c.id, case when c.kind = 'fbclid' then 'meta' else 'google' end, g.goal, gen_random_uuid(), g.cents, now() - interval '1 hour'
    from outbound_ad_clicks c, (values ('booked', null::int), ('booked', null), ('won', 410000), ('bought', 20000)) g(goal, cents) where c.organization_id = ${org}`;
  await page.reload();
  await expect(page.getByRole("row", { name: /Becomes a client/ })).toContainText("$4,100");
  await shot(page, "ads-results");

  await page.getByRole("button", { name: "Choose what counts" }).click();
  await page.getByRole("switch", { name: "Books a meeting" }).click();
  await page.getByLabel("Its name in Google Ads").nth(1).fill("Signed client");
  await shot(page, "ads-goals");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Not sent back")).toBeVisible();

  await page.getByRole("button", { name: "Show address and password" }).click();
  const [url, user, password] = await Promise.all(["Address", "User name", "Password"].map((l) => page.getByRole("dialog").getByLabel(l, { exact: true }).inputValue()));
  await shot(page, "ads-google");
  const get = (pass: string) => page.request.get(new URL(url).pathname, { headers: { authorization: `Basic ${Buffer.from(`${user}:${pass}`).toString("base64")}` } });
  const csv = await (await get(password)).text();
  expect(csv).toContain("Google-click-12345");
  expect(csv).toContain("Signed client");
  expect(csv).not.toMatch(/Facebook-click|Meeting booked|visitor\.test/);
  await page.getByRole("button", { name: "New password" }).click();
  await shot(page, "ads-fresh");
  await page.getByRole("button", { name: "Make a new one" }).click();
  await expect(page.getByRole("dialog").getByLabel("Password", { exact: true })).not.toHaveValue(password);
  expect((await get(password)).status()).toBe(401);
  await page.getByRole("button", { name: "Done" }).click();

  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await page.getByLabel("Dataset ID").fill("123456789012345");
  await page.getByLabel("Access token").fill("EAAB".padEnd(80, "x"));
  await shot(page, "ads-meta");
  await page.getByRole("dialog").getByRole("button", { name: "Connect" }).click();
  await expect(page.getByText("Connected", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Send a test" }).click();
  await page.getByLabel("Test code").fill("TEST4242");
  await page.getByRole("dialog").getByRole("button", { name: "Send a test" }).click();
  await expect.poll(() => meta.find((m) => m.body.test_event_code === "TEST4242")?.path).toBe("/v25.0/123456789012345/events");

  const beat = async () => {
    await db`delete from rate_limit where key like '%heartbeat%'`;
    await page.reload();
  };
  const real = () => meta.filter((m) => !m.body.test_event_code);
  refuse = true;
  await expect(async () => {
    await beat();
    await expect(page.getByText("Not getting through")).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 40_000 });
  await shot(page, "ads-problem");
  refuse = false;
  await db`update outbound_ad_setups set checked_at = now() - interval '2 hours' where organization_id = ${org}`;
  await expect(async () => {
    await beat();
    await expect(page.getByText("Connected", { exact: true })).toBeVisible({ timeout: 3000 });
  }).toPass({ timeout: 40_000 });
  expect(real().at(-1)!.body.data.map((e) => e.event_name).sort()).toEqual(["Lead", "Purchase", "Subscribe"]);
  expect(real().at(-1)!.body.data[0].user_data.fbc).toMatch(/^fb\.1\.\d{13}\.Facebook-click-12345$/);

  await page.getByRole("button", { name: "More for Facebook and Instagram" }).click();
  await page.getByRole("menuitem", { name: "Disconnect" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Disconnect" }).click();
  await expect(page.getByText("Not connected")).toBeVisible();
});
