import { expect, test, type Page } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

/** Picks the second day with free times, then the first time on it. */
async function pick(page: Page, nth = 1) {
  const days = page.getByRole("dialog").getByRole("button", { name: /^\w+day, \w+ \d+$/ });
  await expect(days.first()).toBeVisible();
  await days.nth(nth).click();
  await page.getByRole("group", { name: "Free times" }).getByRole("button").first().click();
}

test("a weekly call is booked, moved and canceled, and a to-do comes back", async ({ page, browser }) => {
  test.setTimeout(200_000);
  const org = await signUpAgency(page, { name: "Rae Repeat", email: "rae@repeats.test", password: "repeats-pass-123" }, "Harbour Growth");
  const [me] = await db`select id from "user" where email = 'rae@repeats.test'`;
  const hours = Object.fromEntries(["mon", "tue", "wed", "thu", "fri", "sat", "sun"].map((d) => [d, [["09:00", "17:00"]]]));
  await db`insert into outbound_booking_types (organization_id, key, slug, name, minutes, step_minutes, how, host_ids, hours, notice_hours, horizon_days, reminders) values (${org}, 'marketing_call', 'weekly-call', 'Marketing call', 30, 30, 'phone', ${[me.id]}, ${db.json(hours)}, 0, 60, '[]')`;
  const [{ id: prospect }] = await db`insert into outbound_prospects (organization_id, company, contact_name, email, phone, owner_id, stage) values (${org}, 'Coastal Roofing', 'Cora Coast', 'cora@repeats9.test', '9025550123', ${me.id}, 'meeting') returning id`;

  await page.goto(`/outbound/prospects/${prospect}`);
  await page.getByRole("button", { name: "Book one" }).click();
  await pick(page);
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Repeat").selectOption("week");
  await expect(dialog.getByLabel("How many")).toHaveValue("12");
  await dialog.getByLabel("How many").fill("40");
  await expect(dialog.getByText("From 2 to 26")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /^Book/ })).toBeDisabled();
  await dialog.getByLabel("How many").fill("8");
  await expect(dialog.getByText("Every date is free.")).toBeVisible();
  // Somebody takes one of them meanwhile.
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await page.getByRole("button", { name: "Book one" }).click();
  await pick(page);
  const at = (await dialog.getByRole("button", { name: /^Book / }).textContent())!;
  await dialog.getByLabel("Repeat").selectOption("week");
  await dialog.getByLabel("How many").fill("8");
  await expect(dialog.getByRole("button", { name: "Book 8 meetings" })).toBeVisible();
  const third = (await dialog.getByRole("list", { name: "Dates" }).getByRole("listitem").nth(2).textContent())!;
  await db`insert into outbound_bookings (organization_id, host_id, title, starts_at, ends_at, status, source) select ${org}, ${me.id}, 'Away', d, d + interval '1 day', 'blocked', 'team' from (select ((to_date(${`${third.slice(4)} ${new Date(Date.now() + 25 * 86400_000).getFullYear()}`}, 'Mon DD YYYY'))::timestamp at time zone 'America/Halifax') as d) x`;
  await dialog.getByLabel("How many").fill("7");
  await expect(dialog.getByText("1 of 7 dates isn't free, so that one is left out.")).toBeVisible();
  await shot(page, "rp-book");
  await dialog.getByRole("button", { name: "Book 6 meetings" }).click();
  await expect(page.getByText(/^6 meetings booked\. .* wasn't free$/)).toBeVisible();
  await expect(page.getByText("Every week, 5 more after this")).toBeVisible();
  expect(at).toMatch(/9:00 AM/);
  expect(await db`select id from outbound_bookings where organization_id = ${org} and status = 'booked'`).toHaveLength(6);

  // A to-do that comes back.
  await page.getByLabel("New to-do").fill("Send Cora the monthly numbers");
  await expect(page.getByLabel("Repeat")).toHaveCount(0);
  await page.getByLabel("Due", { exact: true }).fill("2027-01-29T16:00");
  await page.getByLabel("Repeat").selectOption("month");
  await page.getByRole("button", { name: "Add to-do" }).click();
  await expect(page.getByText(/Jan 29, 4:00 PM, every month/)).toBeVisible();
  await shot(page, "rp-prospect");
  // The long link in the email doesn't push the page wider than a phone.
  const size = page.viewportSize()!;
  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await page.setViewportSize(size);
  await page.getByRole("checkbox", { name: "Done: Send Cora the monthly numbers" }).click();
  await expect(page.getByText(/4:00 PM, every month/)).toBeVisible();
  await expect.poll(async () => (await db`select id from tasks where organization_id = ${org}`).length).toBe(2);
  await page.getByRole("button", { name: "Stop repeating: Send Cora the monthly numbers" }).click();
  await expect(page.getByText("It won't come back after this one")).toBeVisible();
  await expect(page.getByText(/every month/)).toHaveCount(0);

  // The whole series goes to another time.
  await page.getByRole("button", { name: /^Move Marketing call/ }).click();
  await expect(dialog.getByText(/^Now /)).toBeVisible();
  await dialog.getByRole("radio", { name: "This one and the 5 after it" }).check();
  await expect(page.getByRole("group", { name: "Free times" })).toBeVisible();
  await page.getByRole("group", { name: "Free times" }).getByRole("button", { name: "2:00 PM", exact: true }).click();
  await shot(page, "rp-move");
  await dialog.getByRole("button", { name: /^Move to/ }).click();
  await expect(page.getByText("6 meetings moved")).toBeVisible();
  const [{ n }] = await db`select count(*)::int as n from outbound_bookings where organization_id = ${org} and status = 'booked' and to_char(starts_at at time zone 'America/Halifax', 'HH24:MI') = '14:00'`;
  expect(n).toBe(6);

  // The list says it repeats, and canceling asks which ones.
  await page.goto("/outbound/bookings");
  await expect(page.getByText("Every week", { exact: true }).first()).toBeVisible();
  await shot(page, "rp-list");
  await page.getByRole("button", { name: "Cancel", exact: true }).last().click();
  await expect(dialog.getByRole("radio")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Keep it" }).click();
  await page.getByRole("button", { name: "Cancel", exact: true }).nth(3).click();
  await dialog.getByRole("radio", { name: "This one and the 2 after it" }).check();
  await shot(page, "rp-cancel");
  await dialog.getByRole("button", { name: "Cancel 3 meetings" }).click();
  await expect(page.getByText("3 meetings canceled")).toBeVisible();

  // The client sees the rest of them from the link in the email.
  const [mail] = await db`select body from outbound_messages where organization_id = ${org} and channel = 'email' and body like '%every week%' limit 1`;
  const link = String(mail.body).match(/\/b\/m\/\S+/)![0];
  const ctx = await browser.newContext({ viewport: page.viewportSize()! });
  const g = await ctx.newPage();
  const errors: string[] = [];
  g.on("pageerror", (e) => errors.push(e.message));
  await g.goto(link);
  await expect(g.getByRole("heading", { name: "Also booked" })).toBeVisible();
  await expect(g.getByText("Every week", { exact: true })).toBeVisible();
  await expect(g.getByRole("region", { name: "Also booked" }).getByRole("link")).toHaveCount(2);
  await shot(g, "rp-guest");
  await g.getByRole("region", { name: "Also booked" }).getByRole("link").first().click();
  await expect(g).not.toHaveURL(new RegExp(link.replaceAll(".", "\\.")));
  await expect(g.getByRole("region", { name: "Also booked" }).getByRole("link")).toHaveCount(2);
  await g.getByRole("button", { name: "Cancel it" }).click();
  await g.getByRole("radio", { name: "This one and the one after it" }).check();
  await shot(g, "rp-guest-cancel");
  await g.getByRole("button", { name: "Cancel 2 meetings" }).click();
  await expect(g.getByRole("heading", { name: "This meeting is canceled" })).toBeVisible();
  await expect(g.getByRole("heading", { name: "Still booked" })).toBeVisible();
  await expect(g.getByRole("region", { name: "Still booked" }).getByRole("link")).toHaveCount(1);
  expect(errors).toEqual([]);
  await ctx.close();

  // Every other kind of business has it on the dashboard's list.
  await db`update organizations set industries = array['exterior_cleaning'] where id = ${org}`;
  await page.goto("/dashboard");
  const add = page.getByLabel("New task");
  await add.fill("Check the voicemail");
  await expect(page.getByLabel("Repeat")).toHaveCount(0);
  await page.getByRole("button", { name: "Tomorrow", exact: true }).click();
  await page.getByLabel("Repeat").selectOption("day");
  await shot(page, "rp-dash");
  await add.press("Enter");
  await expect(page.getByText(/5:00 PM, every day/)).toHaveCount(1);
  const due = await page.getByText(/5:00 PM, every day/).textContent();
  await page.getByRole("button", { name: "Check off Check the voicemail" }).click();
  await expect(page.getByText(/5:00 PM, every day/)).not.toHaveText(due!);
});
