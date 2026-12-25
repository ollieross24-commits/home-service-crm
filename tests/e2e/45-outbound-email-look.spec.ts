import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("add a button, see the email first, and put the logo on emails that go out by themselves", async ({ page }) => {
  test.setTimeout(150_000);
  const org = await signUpAgency(page, { name: "Lou Look", email: "lou@look.test", password: "look-pass-123" }, "Look Agency");
  await db`update organizations set address_line1 = '1 Main St', city = 'Halifax', branding = '{"primaryColor":"#7a2e8f"}' where id = ${org}`;
  await db`insert into outbound_links (organization_id, name, key, url, code) values (${org}, 'Price list', 'price_list', 'https://example.com/prices', 'lookcode')`;
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, email, consent_basis, consent_note, consent_at) values (${org}, 'Harbour Roofing', 'Hana Lee', 'hana@harbour.test', 'express', 'Said yes on the call', now()) returning id`;

  await page.goto(`/outbound/prospects/${p.id}`);
  await page.getByRole("button", { name: "Email", exact: true }).click();
  const box = page.getByLabel("Message", { exact: true });
  await page.getByLabel("Subject").fill("An idea for {{company}}");
  await box.fill("Hi {{first_name}},\n\nHere it is.");
  await page.getByRole("button", { name: "Add a button" }).click();
  const maker = page.getByRole("group", { name: "Add a button" });
  await maker.getByLabel("Words on it").fill("See our prices");
  await maker.getByLabel("Where it goes").selectOption({ label: "A web address" });
  await expect(maker.getByRole("button", { name: "Add it" })).toBeDisabled();
  await maker.getByLabel("Web address").fill("example.com/prices");
  await shot(page, "look-button");
  await maker.getByLabel("Web address").press("Enter");
  await expect(box).toHaveValue("Hi {{first_name}},\n\nHere it is.\n\n[See our prices](https://example.com/prices)\n\n");
  await page.getByRole("button", { name: "Preview" }).click();
  const seen = page.getByRole("group", { name: "Preview" });
  await expect(seen.getByText("An idea for Northside Heating")).toBeVisible();
  const mail = seen.frameLocator("iframe");
  await expect(mail.getByText("Hi Dana,")).toBeVisible();
  await expect(mail.getByRole("link", { name: "See our prices" })).toHaveCSS("color", "rgb(255, 255, 255)");
  // One person writing to another: no logo, no business name on top.
  await expect(mail.locator("strong")).toHaveCount(0);
  await shot(page, "look-preview");
  // Nothing is connected here, and it says so.
  await seen.getByRole("button", { name: "Send me a test" }).click();
  await expect(page.getByText(/The test didn't go out/)).toBeVisible();
  await seen.getByRole("button", { name: "Keep writing" }).click();
  await expect(box).toHaveValue(/See our prices/);

  await page.goto("/outbound/messages");
  await page.getByRole("button", { name: "How emails look" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("radio", { name: /With your logo/ }).check();
  await expect(dialog.getByText(/You haven't added a logo/)).toBeVisible();
  await expect(dialog.frameLocator("iframe").locator("strong")).toHaveText("Look Agency");
  await shot(page, "look-dialog");
  await dialog.getByRole("button", { name: "Use this look" }).click();
  await expect(dialog).toBeHidden();
  const [o] = await db`select branding from organizations where id = ${org}`;
  expect(o.branding).toEqual({ primaryColor: "#7a2e8f", emailLook: "logo" });

  // Emails to many follow it.
  await page.goto("/outbound/prospects");
  await page.getByLabel("Select this page").click();
  await page.getByLabel("What to change").selectOption({ label: "Send an email or text" });
  await dialog.getByLabel("Subject").fill("Hello");
  await dialog.getByLabel("Message", { exact: true }).fill("Hi {{first_name}}");
  await dialog.getByRole("button", { name: "Add a button" }).click();
  await dialog.getByLabel("Words on it").fill("Prices");
  await dialog.getByLabel("Where it goes").selectOption({ label: "Price list" });
  await dialog.getByRole("button", { name: "Add it" }).click();
  await expect(dialog.getByLabel("Message", { exact: true })).toHaveValue("Hi {{first_name}}\n\n[Prices]({{link.price_list}})\n\n");
  await dialog.getByRole("button", { name: "Preview" }).click();
  await expect(dialog.frameLocator("iframe").locator("strong")).toHaveText("Look Agency");

  await page.setViewportSize({ width: 390, height: 844 });
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await shot(page, "look-phone");
});
