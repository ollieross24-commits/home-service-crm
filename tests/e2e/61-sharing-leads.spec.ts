import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("prospects are shared out between people, and callers can be limited to their own", async ({ page, browser }) => {
  test.setTimeout(240_000);
  const org = await signUpAgency(page, { name: "Shay Shares", email: "shay@sharing.test", password: "sharing-pass-1234" }, "Sharing Agency");
  // Rae has an account of her own and joins this team as a caller.
  const hers = await browser.newContext();
  const rae = await hers.newPage();
  await signUpAgency(rae, { name: "Rae Okafor", email: "rae@sharing.test", password: "sharing-pass-1234" }, "Raes Own");
  await hers.addCookies([{ name: "active_org", value: org, url: "http://localhost:3100" }]);
  const [{ id: raeId }] = await db`select id from "user" where email = 'rae@sharing.test'`;
  const [{ id: abe }] = await db`insert into "user" (name, email, email_verified) values ('Abe Chen', 'abe@sharing.test', true) returning id`;
  for (const u of [raeId, abe]) await db`insert into memberships (organization_id, user_id, role_id, status) select ${org}, ${u}, id, 'active' from roles where organization_id = ${org} and key = 'sales'`;
  for (const [i, company] of ["Harbour Roofing", "Tidewater Heating", "Northside Paving", "Red Sands Dental"].entries())
    await db`insert into outbound_prospects (organization_id, company, contact_name, phone, region, created_at) values (${org}, ${company}, 'Hana Lee', ${`902555010${i}`}, 'PE', now() - make_interval(mins => ${10 - i}))`;

  // Split four between two people.
  await page.goto("/outbound/prospects");
  await page.getByRole("checkbox", { name: "Select this page" }).check();
  await page.getByLabel("What to change").selectOption("share");
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Share out" })).toBeDisabled();
  await dialog.getByLabel("Rae Okafor").check();
  await dialog.getByLabel("Abe Chen").check();
  await expect(dialog).toContainText("2 each");
  await shot(page, "share-out");
  await dialog.getByRole("button", { name: "Share out" }).click();
  await expect(page.getByText("4 changed")).toBeVisible();
  expect(await db`select count(*)::int as n from outbound_prospects where organization_id = ${org} and owner_id = ${raeId}`).toEqual([{ n: 2 }]);

  // Rae sees everything until the switch is on.
  await rae.goto("/outbound/prospects");
  await expect(rae.getByRole("link", { name: "Tidewater Heating" })).toBeVisible();
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.getByRole("menuitem", { name: "Who sees which prospects" }).click();
  await expect(page.getByRole("dialog")).toContainText("Abe Chen and Rae Okafor");
  await shot(page, "who-sees-what");
  await page.getByRole("switch", { name: "Callers only see their own prospects" }).click();
  await expect(page.getByText("Callers only see their own prospects now")).toBeVisible();
  await page.keyboard.press("Escape");

  const [other] = await db`select id from outbound_prospects where organization_id = ${org} and company = 'Tidewater Heating'`;
  await rae.reload();
  await expect(rae.getByRole("link", { name: "Harbour Roofing" })).toBeVisible();
  await expect(rae.getByRole("link", { name: "Tidewater Heating" })).toHaveCount(0);
  await expect(rae.getByRole("button", { name: "More", exact: true })).toBeVisible();
  await rae.goto(`/outbound/prospects/${other.id}`);
  await expect(rae.getByText("We couldn't find that")).toBeVisible();
  await expect(rae.getByText("Tidewater Heating")).toHaveCount(0);
  await shot(rae, "not-hers");

  // She lets one go, and can't pick anybody else for it.
  await rae.goto("/outbound/prospects");
  await rae.getByRole("link", { name: "Harbour Roofing" }).click();
  const owner = rae.getByLabel("Owner", { exact: true });
  await expect(owner.locator("option")).toHaveText(["Nobody", "Rae Okafor"]);
  await shot(rae, "prospect-owner");
  await owner.selectOption({ label: "Nobody" });
  await expect(rae.getByText("No owner now")).toBeVisible();

  // A workflow that hands new ones out in turn.
  await page.goto("/outbound/workflows/new");
  await page.getByRole("button", { name: /Add a step/ }).first().click();
  await page.getByRole("menuitem", { name: "Give them to someone" }).click();
  await page.getByLabel("Rae Okafor").check();
  await page.getByLabel("Abe Chen").check();
  await expect(page.getByText("They take turns.")).toBeVisible();
  await shot(page, "take-turns");
  await page.getByRole("button", { name: "Give them to someone", exact: true }).click();
  await expect(page.getByText("Give them to Rae Okafor and Abe Chen in turn")).toBeVisible();
  await rae.goto("/outbound/workflows");
  await expect(rae.getByRole("link", { name: "New workflow" })).toHaveCount(0);
  await hers.close();
});
