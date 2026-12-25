import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("a workshop fills up, everybody is on one list, and it's canceled for all of them", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Wanda Workshop", email: "wanda@workshop.test", password: "workshop-pass-123" }, "Workshop Agency");
  await page.goto("/outbound/bookings");
  await page.getByRole("button", { name: "New booking page" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Name", { exact: false }).first().fill("Get more reviews: live workshop");
  await form.getByLabel("Minutes", { exact: true }).fill("60");
  await form.getByLabel("People per time").fill("3");
  await expect(form.getByText("A group meets by video or in person.")).toBeVisible();
  await expect(form.getByRole("button", { name: "Save", exact: true })).toBeDisabled();
  await form.getByLabel("How you meet").selectOption("video");
  await form.getByLabel(/Link to join/).fill("https://meet.google.com/abc-defg-hij");
  await shot(page, "group-type");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/up to 3 people/)).toBeVisible();
  const slug = (await db`select slug from outbound_booking_types where organization_id = ${org}`)[0].slug;

  const ctx = await browser.newContext({ timezoneId: "America/Toronto" });
  const g = await ctx.newPage();
  const book = async (name: string, n: number) => {
    await g.goto(`/b/${slug}`);
    await expect(g.getByText(/with other people/)).toBeVisible();
    const time = g.getByRole("group", { name: "Free times" }).getByRole("button").first();
    await expect(time).toContainText(n === 1 ? "1 place left" : `${n} places left`);
    if (n < 3) await shot(g, `group-times-${n}`);
    await time.click();
    await g.getByRole("button", { name: /^Continue with/ }).click();
    await g.getByLabel(/Your name/).fill(name);
    await g.getByLabel("Business name").fill(`${name.split(" ")[0]}'s Place`);
    await g.getByLabel(/^Email/).fill(`${name.split(" ")[0].toLowerCase()}@guests.test`);
    await g.getByRole("button", { name: "Book it" }).click();
    await expect(g.getByRole("heading", { name: "You're booked" })).toBeVisible();
  };
  await book("Ana Alder", 3);
  await book("Ben Birch", 2);
  await expect(g.getByText("Ana")).toBeHidden();
  await book("Cleo Cedar", 1);
  const taken = await db`select count(*)::int as n, count(distinct starts_at)::int as times from outbound_bookings where organization_id = ${org}`;
  expect(taken[0]).toEqual({ n: 3, times: 1 });
  await ctx.close();

  await page.reload();
  await expect(page.getByText("3 of 3 places taken")).toBeVisible();
  for (const n of ["Ana Alder", "Ben Birch", "Cleo Cedar"]) await expect(page.getByRole("link", { name: n })).toBeVisible();
  await shot(page, "group-list");
  await page.getByRole("button", { name: "Cancel for everyone" }).click();
  await expect(page.getByRole("dialog").getByText("3 people get an email saying it's canceled.")).toBeVisible();
  await page.getByRole("dialog").getByLabel("A line for them").fill("I'm down with the flu. I'll send new dates.");
  await shot(page, "group-cancel");
  await page.getByRole("dialog").getByRole("button", { name: "Cancel meeting" }).click();
  await expect(page.getByText("Meeting canceled. 3 people are told")).toBeVisible();
  await expect(page.getByRole("button", { name: "Open it again" })).toBeVisible();

  // The same three, as if the workshop had just ended.
  await db`delete from outbound_bookings where organization_id = ${org} and status = 'blocked'`;
  await db`update outbound_bookings set status = 'booked', cancel_reason = null, starts_at = now() - interval '2 hours', ends_at = now() - interval '1 hour' where organization_id = ${org}`;
  await page.reload();
  await shot(page, "group-after");
  await page.getByRole("listitem").filter({ has: page.getByRole("link", { name: "Ben Birch" }) }).last().getByRole("button", { name: "No", exact: true }).click();
  await expect(page.getByText("Marked as a no-show")).toBeVisible();
  await page.getByRole("button", { name: "All 2 showed up" }).click();
  await expect(page.getByText("2 people marked as shown up")).toBeVisible();
  await expect.poll(async () => (await db`select status, count(*)::int as n from outbound_bookings where organization_id = ${org} group by status order by status`).map((r) => [r.status, r.n])).toEqual([["done", 2], ["no_show", 1]]);
});
