import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("connect your own calendar, and see when it stops working", async ({ page }) => {
  test.setTimeout(120_000);
  const org = await signUpAgency(page, { name: "Cal Endar", email: "cal@calendar.test", password: "busy-times-pass-123" }, "Compass Marketing");
  await page.goto("/outbound/bookings");
  await page.getByRole("button", { name: "Connect a calendar" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Private calendar address").fill("my calendar");
  await dialog.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(dialog.getByText("Paste the whole address. It starts with https:// or webcal://.")).toBeVisible();
  await shot(page, "cal-connect");
  await page.keyboard.press("Escape");

  // No calendar can be reached from here, so stand in for two that were connected.
  const [{ user_id }] = await db`select user_id from memberships where organization_id = ${org}`;
  await db`insert into calendar_links (organization_id, user_id, url, host, name, unread) values (${org}, ${user_id}, 'x', 'calendar.google.com', 'cal@calendar.test', 1)`;
  await db`insert into calendar_links (organization_id, user_id, url, host, error, read_at) values (${org}, ${user_id}, 'x', 'outlook.office365.com', ${"There's no calendar at that address any more. Copy it again from your calendar."}, now() - interval '2 days')`;
  await page.reload();
  await expect(page.getByText("cal@calendar.test")).toBeVisible();
  await expect(page.getByText(/One repeating event has a pattern/)).toBeVisible();
  await expect(page.getByText(/There's no calendar at that address any more/)).toBeVisible();
  await shot(page, "cal-connected");
  await page.getByRole("button", { name: "Disconnect outlook.office365.com" }).click();
  await expect(page.getByText("Calendar disconnected")).toBeVisible();
  await expect(page.getByText("outlook.office365.com")).toBeHidden();
  expect(await db`select host from calendar_links where organization_id = ${org}`).toHaveLength(1);
});
