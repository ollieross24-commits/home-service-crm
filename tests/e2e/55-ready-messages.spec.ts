import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("start from a ready-made message, get your own words back, and save them", async ({ page }) => {
  test.setTimeout(120_000);
  const org = await signUpAgency(page, { name: "Rae Ready", email: "rae@ready.test", password: "ready-pass-1234" }, "Ready Agency");
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, email, phone, region, consent_basis, consent_note, consent_at) values (${org}, 'Harbour Roofing', 'Hana Lee', 'hana@ready.test', '9025550191', 'NS', 'express', 'Said yes on the call', now()) returning id`;

  await page.goto(`/outbound/prospects/${p.id}`);
  await page.getByRole("button", { name: "Email", exact: true }).click();
  const picker = page.getByLabel("Start from a message");
  const words = page.getByLabel("Message", { exact: true });
  await picker.selectOption({ label: "No answer yet" });
  await expect(page.getByLabel("Subject")).toHaveValue("Did this reach you?");
  await expect(words).toHaveValue(/One word back is plenty/);
  // Ready-made words are already kept, so there is nothing to save.
  await expect(page.getByRole("button", { name: "Save to use again" })).toHaveCount(0);
  await shot(page, "ready-email");

  await page.getByLabel("Subject").fill("Two minutes, {{first_name}}?");
  await words.fill("Hi {{first_name}}, my own words.");
  await picker.selectOption({ label: "Welcome" });
  await expect(words).toHaveValue(/Thanks for choosing us/);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(words).toHaveValue("Hi {{first_name}}, my own words.");

  await page.getByRole("button", { name: "Save to use again" }).click();
  await expect(page.getByRole("button", { name: "Save to use again" })).toHaveCount(0);
  await picker.selectOption({ label: "Two minutes, {{first_name}}?" });
  const saved = await db`select kind, title, body from outbound_scripts where organization_id = ${org} and kind = 'email'`;
  expect(saved.map((s) => ({ ...s }))).toEqual([{ kind: "email", title: "Two minutes, {{first_name}}?", body: "Hi {{first_name}}, my own words." }]);
  await shot(page, "ready-saved");

  await page.getByRole("button", { name: "Text", exact: true }).click();
  await picker.selectOption({ label: "After you emailed" });
  await expect(words).toHaveValue(/Did it reach you/);
  await shot(page, "ready-text");
});
