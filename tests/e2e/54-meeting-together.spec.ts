import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("three people in one meeting: one page, one time, everybody's names", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Tara Together", email: "tara@together.test", password: "together-pass-123" }, "Threefold Growth");
  for (const name of ["Moe Designer", "Ann Ads"]) {
    const id = randomUUID();
    await db`insert into "user" (id, name, email, email_verified) values (${id}, ${name}, ${`${id}@together.test`}, true)`;
    await db`insert into memberships (organization_id, user_id, role_id, status) select ${org}, ${id}, id, 'active' from roles where organization_id = ${org} and key = 'sales'`;
  }
  await page.goto("/outbound/bookings");
  await page.getByRole("button", { name: "New booking page" }).click();
  const form = page.getByRole("dialog");
  await form.getByLabel("Name", { exact: false }).first().fill("Kickoff call");
  await expect(form.getByLabel("In each meeting")).toBeHidden();
  await form.getByLabel("Moe Designer").click();
  await form.getByLabel("Ann Ads").click();
  await form.getByLabel("In each meeting").selectOption("all");
  await expect(form.getByText("Times show only when all of them are free", { exact: false })).toBeVisible();
  await form.getByLabel("In each meeting").scrollIntoViewIfNeeded();
  await shot(page, "together-type");
  await form.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText(/3 hosts together/)).toBeVisible();
  const [{ slug }] = await db`select slug from outbound_booking_types where organization_id = ${org}`;

  const ctx = await browser.newContext({ timezoneId: "America/Toronto" });
  const g = await ctx.newPage();
  await g.goto(`/b/${slug}`);
  await g.getByRole("group", { name: "Free times" }).getByRole("button").first().click();
  await g.getByRole("button", { name: /^Continue with/ }).click();
  await g.getByLabel(/Your name/).fill("Gail Guest");
  await g.getByLabel("Business name").fill("Gail's Gutters");
  await g.getByLabel(/^Email/).fill("gail@guests.test");
  await g.getByLabel(/^Phone|^Number|phone/i).first().fill("902-555-0177");
  await g.getByRole("button", { name: "Book it" }).click();
  await expect(g.getByRole("heading", { name: "You're booked" })).toBeVisible();
  const [b] = await db`select id from outbound_bookings where organization_id = ${org} and with_id is null`;
  expect((await db`select status from outbound_bookings where with_id = ${b.id}`).map((x) => x.status)).toEqual(["blocked", "blocked"]);
  for (const n of ["Tara Together", "Moe Designer", "Ann Ads"]) await expect(g.getByText(n, { exact: false }).first()).toBeVisible();
  await shot(g, "together-guest");
  await ctx.close();

  await page.reload();
  await expect(page.getByRole("link", { name: "Gail Guest" })).toHaveCount(1);
  await expect(page.getByText(/With .* and /)).toBeVisible();
  await expect(page.getByRole("button", { name: "Open it again" })).toHaveCount(0);
  await shot(page, "together-list");
});
