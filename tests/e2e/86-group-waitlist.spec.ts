import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("a full workshop has a waitlist, and whoever waits gets the place that opens", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Wilma Waitlist", email: "wilma@waitlist.test", password: "waitlist-pass-123" }, "Waitlist Agency");
  await page.goto("/outbound/bookings");
  await page.getByRole("button", { name: "New booking page" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Name", { exact: false }).first().fill("Get more reviews: live workshop");
  await form.getByLabel("Minutes", { exact: true }).fill("60");
  await form.getByLabel("How you meet").selectOption("video");
  await form.getByLabel(/Link to join/).fill("https://meet.google.com/abc-defg-hij");
  await expect(form.getByText("Offer a waitlist when a time is full")).toBeHidden();
  await form.getByLabel("People per time").fill("2");
  await expect(form.getByRole("checkbox", { name: /Offer a waitlist/ })).toBeChecked();
  await shot(page, "waitlist-setting");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/up to 2 people/)).toBeVisible();
  const slug = (await db`select slug from outbound_booking_types where organization_id = ${org}`)[0].slug;

  const ctx = await browser.newContext({ timezoneId: "America/Toronto" });
  const g = await ctx.newPage();
  const first = g.getByRole("group", { name: "Free times" }).getByRole("button").first();
  const fill = async (name: string) => {
    await g.getByLabel(/Your name/).fill(name);
    await g.getByLabel("Business name").fill(`${name.split(" ")[0]}'s Place`);
    await g.getByLabel(/^Email/).fill(`${name.split(" ")[0].toLowerCase()}@guests.test`);
  };
  const meetings: string[] = [];
  for (const name of ["Ana Alder", "Ben Birch"]) {
    await g.goto(`/b/${slug}`);
    await first.click();
    await g.getByRole("button", { name: /^Continue with/ }).click();
    await fill(name);
    await g.getByRole("button", { name: "Book it" }).click();
    await expect(g.getByRole("heading", { name: "You're booked" })).toBeVisible();
    meetings.push(g.url());
  }
  for (const name of ["Cleo Cedar", "Dov Dogwood"]) {
    await g.goto(`/b/${slug}`);
    await expect(first).toContainText("Full, waitlist");
    await first.click();
    if (name.startsWith("Cleo")) await shot(g, "waitlist-times");
    await g.getByRole("button", { name: /^Join the waitlist for/ }).click();
    await g.getByRole("button", { name: "Join the waitlist" }).click();
    await expect(g.getByRole("heading", { name: "You're on the waitlist" })).toBeHidden();
    await fill(name);
    if (name.startsWith("Cleo")) await shot(g, "waitlist-form");
    await g.getByRole("button", { name: "Join the waitlist" }).click();
    await expect(g.getByRole("heading", { name: "You're on the waitlist" })).toBeVisible();
    await expect(g.getByText(`${name.split(" ")[0].toLowerCase()}@guests.test`)).toBeVisible();
    if (name.startsWith("Cleo")) await shot(g, "waitlist-joined");
  }

  const link = async (name: string) => {
    const [m] = await db`select m.body from outbound_messages m join outbound_prospects p on p.id = m.prospect_id where p.organization_id = ${org} and p.contact_name = ${name} and m.body like '%/b/w/%' order by m.created_at desc limit 1`;
    return new URL((m.body as string).match(/https?:\/\/\S+\/b\/w\/\S+/)![0]).pathname;
  };
  await g.goto(await link("Cleo Cedar"));
  await expect(g.getByRole("heading", { name: "You're on the waitlist" })).toBeVisible();
  await shot(g, "waitlist-status");

  await page.reload();
  await expect(page.getByText("2 of 2 places taken")).toBeVisible();
  await expect(page.getByText("2 waiting for a place")).toBeVisible();
  await expect(page.getByRole("button", { name: "Give a place" })).toHaveCount(0);
  await shot(page, "waitlist-team");

  // Ana can't come, so Cleo gets an email and takes her place.
  await g.goto(meetings[0]);
  await g.getByRole("button", { name: "Cancel it" }).click();
  await g.getByRole("button", { name: "Cancel the meeting" }).click();
  await expect(g.getByRole("heading", { name: "This meeting is canceled" })).toBeVisible();
  await expect.poll(async () => (await db`select count(*)::int as n from outbound_messages m join outbound_prospects p on p.id = m.prospect_id where p.organization_id = ${org} and m.subject like 'A place opened%'`)[0].n).toBe(2);
  await page.reload();
  await expect(page.getByRole("button", { name: "Give a place" })).toHaveCount(2);
  await shot(page, "waitlist-team-open");
  await g.goto(await link("Cleo Cedar"));
  await expect(g.getByRole("heading", { name: "A place is open" })).toBeVisible();
  await shot(g, "waitlist-open");
  await g.getByRole("link", { name: "Take the place" }).click();
  await expect(g.getByLabel(/^Email/)).toHaveValue("cleo@guests.test");
  await g.getByRole("button", { name: "Book it" }).click();
  await expect(g.getByRole("heading", { name: "You're booked" })).toBeVisible();
  await g.goto(await link("Cleo Cedar"));
  await expect(g.getByRole("heading", { name: "You have a place" })).toBeVisible();

  // Dov was too late, and gives up.
  await g.goto(await link("Dov Dogwood"));
  await g.getByRole("button", { name: "Take me off the list" }).click();
  await expect(g.getByRole("heading", { name: "You're off the waitlist" })).toBeVisible();
  await shot(g, "waitlist-left");
  await page.reload();
  await expect(page.getByText("2 of 2 places taken")).toBeVisible();
  await expect(page.getByText(/waiting for a place/)).toBeHidden();
  await ctx.close();
});
