import { expect, test, type Page } from "@playwright/test";
import { OWNER, db, signIn } from "./support";

test.describe.configure({ mode: "serial" });

const PW = "brand-new-password-1"; // set by 01-foundation's password reset test

/** Everything that would reach a customer: emails and texts we sent. Booking requests must add none. The business's own
 * "a customer asked for a time" email to its staff is a notification, not a message to a customer. */
const sentCount = async () => {
  const [r] = await db`select (select count(*) from outbound_emails where category not like 'notification.%') + (select count(*) from messages where direction = 'outbound') as n`;
  return Number(r.n);
};

const state = { customer: "", sentBefore: 0, tokens: [] as string[] };

async function newEstimate(page: Page, title: string) {
  await page.goto(`/estimates/new?customer=${state.customer}`);
  await page.getByLabel("Title").fill(title);
  await page.getByRole("combobox", { name: "Add a service from the price book" }).selectOption({ label: "Window Cleaning · $250.00" });
  await page.getByRole("button", { name: "Save estimate" }).click();
  await page.waitForURL(/\/estimates\/[0-9a-f-]+$/);
  const [row] = await db`select public_token from estimates order by created_at desc limit 1`;
  state.tokens.push(row.public_token);
  return row.public_token as string;
}

/** Opens the customer link in a fresh browser, picks the first window and accepts, the way a customer does. */
async function customerRequests(page: Page, token: string) {
  const ctx = await page.context().browser()!.newContext();
  const cust = await ctx.newPage();
  await cust.goto(`/p/estimate/${token}`);
  await expect(cust.getByText("Prepared for")).toBeVisible();
  const windows = cust.locator("button[aria-pressed]", { hasText: "–" });
  await windows.first().click();
  const canvas = cust.getByLabel("Draw your signature");
  const box = (await canvas.boundingBox())!;
  await cust.mouse.move(box.x + 20, box.y + 40);
  await cust.mouse.down();
  await cust.mouse.move(box.x + 120, box.y + 80, { steps: 8 });
  await cust.mouse.up();
  await cust.getByText("I accept this estimate").click();
  await cust.getByRole("button", { name: "Accept & request this time" }).click();
  await expect(cust.getByText(/will reach out to confirm that time/)).toBeVisible();
  await ctx.close();
}

test.beforeAll(async () => {
  const [c] = await db`select id from customers where display_name = 'Jane Smith' and deleted_at is null limit 1`;
  state.customer = c.id;
  state.sentBefore = await sentCount();
});

test("customers see a couple of arrival windows a day, never a wide open calendar", async ({ page, browser }) => {
  await signIn(page, OWNER.email, PW);
  const token = await newEstimate(page, "Online booking check");
  const ctx = await browser.newContext();
  const cust = await ctx.newPage();
  await cust.goto(`/p/estimate/${token}`);
  await expect(cust.getByText(/not on the dot/)).toBeVisible();
  const windows = cust.locator("button[aria-pressed]", { hasText: "–" });
  await expect(windows.first()).toBeVisible();
  expect(await windows.count()).toBeLessThanOrEqual(2);
  // Each day says how much is left, so nothing reads as empty.
  await expect(cust.getByRole("group", { name: "Days" }).getByText(/times?( left)?$|Fully booked/).first()).toBeVisible();
  await ctx.close();
});

test("a day the business switches off reads as fully booked, and comes back when removed", async ({ page, browser }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/settings/online-booking");
  await expect(page.getByRole("heading", { name: "Online booking" })).toBeVisible();
  // A long stretch, so the first offered day is certainly inside it.
  const from = new Date().toISOString().slice(0, 10);
  const through = new Date(Date.now() + 400 * 86_400_000).toISOString().slice(0, 10);
  await page.getByRole("textbox", { name: "From *" }).fill(from);
  await page.getByRole("textbox", { name: /Through/ }).fill(through);
  await page.getByRole("textbox", { name: /^Note/ }).fill("E2E away");
  await page.getByRole("button", { name: "Block it off" }).click();
  await expect(page.getByText("Blocked for online booking")).toBeVisible();
  await expect(page.getByText("E2E away")).toBeVisible();

  const ctx = await browser.newContext();
  const cust = await ctx.newPage();
  await cust.goto(`/p/estimate/${state.tokens[0]}`);
  await expect(cust.getByText(/Fully booked/).first()).toBeVisible();
  await expect(cust.locator("button[aria-pressed]", { hasText: "–" })).toHaveCount(0);

  await page.getByRole("button", { name: /^Remove block for/ }).click();
  await expect(page.getByText("Block removed")).toBeVisible();
  await cust.reload();
  await expect(cust.locator("button[aria-pressed]", { hasText: "–" }).first()).toBeVisible();
  await ctx.close();
});

test("the window length and times per day are the business's to change", async ({ page, browser }) => {
  await signIn(page, OWNER.email, PW);
  await page.goto("/settings/online-booking");
  await page.getByLabel("Arrival window").selectOption({ label: "3 hours" });
  await page.getByLabel(/Times shown per day/).fill("1");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Online booking saved")).toBeVisible();

  const ctx = await browser.newContext();
  const cust = await ctx.newPage();
  await cust.goto(`/p/estimate/${state.tokens[0]}`);
  const windows = cust.locator("button[aria-pressed]", { hasText: "–" });
  await expect(windows.first()).toBeVisible();
  expect(await windows.count()).toBe(1);
  await ctx.close();

  // Back to the starting point for the rest of the run.
  await page.getByLabel("Arrival window").selectOption({ label: "2 hours" });
  await page.getByLabel(/Times shown per day/).fill("2");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Online booking saved")).toBeVisible();
});

test("a requested time waits for the business: confirm one, decline another, nothing is sent", async ({ page }) => {
  await signIn(page, OWNER.email, PW);
  const t2 = await newEstimate(page, "Second request");
  await customerRequests(page, state.tokens[0]);
  await customerRequests(page, t2);

  // It's a request, not a booking: not scheduled, and the business is told.
  const pending = await db`select id, status from jobs where online_request_status = 'pending' and deleted_at is null order by created_at`;
  expect(pending.length).toBe(2);
  for (const j of pending) expect(j.status).toBe("unscheduled");

  await page.goto("/dashboard");
  await expect(page.getByText(/online booking requests to answer/)).toBeVisible();
  await page.goto("/jobs");
  await expect(page.getByText("2 online booking requests")).toBeVisible();
  await page.getByRole("link", { name: "Review" }).click();
  await page.waitForURL(/\/jobs\/requests/);

  // Confirm the first.
  await page.getByRole("button", { name: "Confirm this time" }).first().click();
  await expect(page.getByText("Nothing is sent for you.").first()).toBeVisible();
  await page.getByRole("button", { name: "Done" }).first().click();
  await expect(page.getByRole("button", { name: "Confirm this time" })).toHaveCount(1);

  // Decline the other.
  page.once("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Decline" }).click();
  await expect(page.getByText("Nothing is sent for you.")).toBeVisible();
  await page.getByRole("button", { name: "Done" }).click();
  await expect(page.getByText("No requests waiting")).toBeVisible();

  const done = await db`select status, online_request_status from jobs where id in ${db(pending.map((j) => j.id))} order by created_at`;
  expect(done.map((j) => `${j.status}/${j.online_request_status}`)).toEqual(["scheduled/confirmed", "unscheduled/declined"]);

  // The customer sees where it stands, in words that don't promise anything.
  const [declined] = await db`select e.public_token from estimates e join jobs j on j.estimate_id = e.id where j.online_request_status = 'declined' and j.deleted_at is null order by j.created_at desc limit 1`;
  if (declined) {
    await page.goto(`/p/estimate/${declined.public_token}`);
    await expect(page.getByText(/couldn't do the time you asked for/)).toBeVisible();
  }

  // Answering a request is the owner's tap on Text or Email. Squall sent nothing itself.
  expect(await sentCount()).toBe(state.sentBefore);
  // The business itself was told about each request.
  const [told] = await db`select count(*) as n from outbound_emails where category = 'notification.job.booking_requested' and subject like 'Jane Smith asked for %'`;
  expect(Number(told.n)).toBeGreaterThanOrEqual(2);
});
