import { expect, test } from "@playwright/test";
import { config } from "dotenv";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });
const PW = "brand-new-password-1";
const env = config({ path: ".env.e2e", processEnv: {} }).parsed!;

test("build a plan, customer signs online, daily run creates the visit job", async ({ page, browser, request }) => {
  await signIn(page, OWNER.email, PW);
  const [cust] = await db`select id from customers where display_name = 'Jane Smith'`;
  await page.goto(`/service-plans/new?customer=${cust.id}`);
  await page.getByLabel("Plan name").fill("Spring & fall windows");
  await page.getByLabel("How often").selectOption("twice_per_year");
  const start = new Date(Date.now() + 10 * 86400_000).toISOString().slice(0, 10);
  await page.getByLabel("First visit").fill(start);
  await page.getByRole("combobox", { name: "Add a service from the price book" }).selectOption({ label: "Window Cleaning · $250.00" });
  await page.getByLabel("Plan discount", { exact: true }).fill("10");
  await expect(page.getByText("$225.00").first()).toBeVisible(); // per visit
  await expect(page.getByText("$450.00").first()).toBeVisible(); // contract value
  await page.getByRole("button", { name: "Save as draft" }).click();
  await page.waitForURL(/\/service-plans\/[0-9a-f-]+$/);

  await page.getByRole("button", { name: "Send to sign" }).click();
  await expect(page.getByText(/Email isn't connected/)).toBeVisible();
  const [plan] = await db`select id, public_token from service_plans order by created_at desc limit 1`;

  const ctx = await browser.newContext();
  const cust2 = await ctx.newPage();
  await cust2.goto(`/p/plan/${plan.public_token}`);
  await expect(cust2.getByRole("heading", { name: "Exterior Window Cleaning Service Plan Agreement" })).toBeVisible();
  await expect(cust2.getByText("$225.00 plus applicable tax").first()).toBeVisible();
  await cust2.getByLabel("Draw your signature").scrollIntoViewIfNeeded();
  const box = (await cust2.getByLabel("Draw your signature").boundingBox())!;
  await cust2.mouse.move(box.x + 20, box.y + 50);
  await cust2.mouse.down();
  await cust2.mouse.move(box.x + 160, box.y + 90, { steps: 10 });
  await cust2.mouse.up();
  await cust2.getByText("I have read and agree").click();
  await cust2.getByRole("button", { name: "Sign agreement" }).click();
  await expect(cust2.getByText("Signed — you're all set.")).toBeVisible();
  await ctx.close();

  await page.reload();
  await expect(page.getByText("Visits · 0 of 2 done")).toBeVisible();
  await expect(page.getByText(/Signed online by Jane Smith/)).toBeVisible();

  // daily housekeeping (what Vercel Cron calls) creates the first visit's job
  const r = await request.get("/api/cron/daily", { headers: { authorization: `Bearer ${env.CRON_SECRET}` } });
  expect(r.ok()).toBe(true);
  const unauth = await request.get("/api/cron/daily");
  expect(unauth.status()).toBe(401);
  await page.reload();
  await expect(page.getByText("Job created").first()).toBeVisible();

  await page.goto("/service-plans");
  await expect(page.getByText("ARR", { exact: true })).toBeVisible();
  await expect(page.getByRole("cell", { name: "$450.00" }).first()).toBeVisible();
});
