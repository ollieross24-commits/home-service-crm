import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("keep several people at one company, and switch who's the main contact", async ({ page }) => {
  test.setTimeout(150_000);
  const org = await signUpAgency(page, { name: "Pia People", email: "pia@people.test", password: "people-pass-1234" }, "People Agency");
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, title, email, phone, region, consent_basis, consent_note, consent_at) values (${org}, 'Harbour Roofing', 'Hana Lee', 'Owner', 'hana@people.test', '9025550181', 'PE', 'express', 'Said yes on a call', now()) returning id`;

  await page.goto(`/outbound/prospects/${p.id}`);
  await expect(page.getByText("Hana Lee is the main contact.")).toBeVisible();
  await page.getByText("Hana Lee is the main contact.").scrollIntoViewIfNeeded();
  await shot(page, "people-empty");
  const add = async (v: { name: string; title: string; phone: string; email?: string; dnc?: boolean }) => {
    await page.getByRole("button", { name: "Add person" }).click();
    const box = page.getByRole("dialog");
    await box.getByLabel("Name").fill(v.name);
    await box.getByLabel("What they do there").fill(v.title);
    await box.getByLabel("Phone").fill(v.phone);
    if (v.email) await box.getByLabel("Email").fill(v.email);
    if (v.dnc) await box.getByText("They asked not to be called").click();
    await box.getByRole("button", { name: "Add person" }).click();
  };
  await add({ name: "Moe Haddad", title: "Office manager", phone: "12" });
  await expect(page.getByText("Enter a 10-digit phone number").first()).toBeVisible();
  await page.getByRole("dialog").getByLabel("Phone").fill("902-555-0182");
  await page.getByRole("dialog").getByLabel("Email").fill("moe@people.test");
  await page.getByRole("dialog").getByRole("button", { name: "Add person" }).click();
  await expect(page.getByRole("link", { name: "Call Moe Haddad" })).toHaveAttribute("href", "tel:+19025550182");
  await add({ name: "Bea Cole", title: "Estimator", phone: "902-555-0183", dnc: true });
  await expect(page.getByText("Bea Cole")).toBeVisible();
  await expect(page.getByRole("link", { name: "Call Bea Cole" })).toHaveCount(0);
  await page.getByText("Bea Cole").scrollIntoViewIfNeeded();
  await shot(page, "people-card");

  await page.goto("/outbound/dialer");
  await expect(page.getByText("Also there")).toBeVisible();
  await expect(page.getByRole("link", { name: "Call Moe Haddad" })).toBeVisible();
  await expect(page.getByText("Bea Cole")).toHaveCount(0);
  await shot(page, "people-dialer");

  await page.goto(`/outbound/prospects/${p.id}`);
  await page.getByRole("button", { name: "Edit Moe Haddad" }).click();
  await shot(page, "people-edit");
  // What's typed there is saved too.
  await page.getByLabel("What they do there").fill("General manager");
  await page.getByRole("button", { name: "Make them the main contact" }).click();
  await expect(page.getByRole("button", { name: "Edit Hana Lee" })).toBeVisible();
  await expect(page.getByText("Moe Haddad is the main contact now").first()).toBeVisible();
  await shot(page, "people-switched");
  const [now] = await db`select contact_name, title, phone, consent_basis from outbound_prospects where id = ${p.id}`;
  expect(now).toMatchObject({ contact_name: "Moe Haddad", title: "General manager", phone: "9025550182", consent_basis: null });

  await page.goto("/outbound/prospects?q=Hana");
  await expect(page.getByRole("link", { name: "Harbour Roofing" }).first()).toBeVisible();

  await page.goto(`/outbound/prospects/${p.id}`);
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "Edit Bea Cole" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Remove" }).click();
  await expect(page.getByRole("button", { name: "Edit Bea Cole" })).toHaveCount(0);
});
