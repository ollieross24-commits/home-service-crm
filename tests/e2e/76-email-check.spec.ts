import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("slips in an address are caught while typing and before sending to many", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Cleo Check", email: "cleo@check.test", password: "checking-pass-1234" }, "Checking Agency");
  await db`update organizations set address_line1 = '1 Main St', city = 'Charlottetown' where id = ${org}`;
  // As if somebody looked before: this machine can't reach the internet's address book.
  await db`insert into mail_domains (domain, ok, checked_at) values ('nowhere-roofing.ca', false, now()), ('hotmial.com', false, now()) on conflict (domain) do update set ok = false, checked_at = now()`;
  for (const [company, contact, email] of [["Harbour Roofing", "Hana Lee", "hana@harbour-roofing.test"], ["Tidewater Plumbing", "Tom Reid", "tom.reid@gmial.com"], ["Red Soil Landscaping", "Rae Doyle", "rae@hotmial.com"], ["Old Mill Roofing", "Ed Mill", "ed@nowhere-roofing.ca"]])
    await db`insert into outbound_prospects (organization_id, company, contact_name, email, region, consent_basis, consent_note, consent_at) values (${org}, ${company}, ${contact}, ${email}, 'PE', 'express', 'Said yes on a call', now())`;

  await page.goto("/outbound/prospects");
  await page.getByLabel("Select this page").click();
  await page.getByLabel("What to change").selectOption({ label: "Send an email or text" });
  await expect(page.getByText("2 will get it, 2 won't")).toBeVisible();
  await expect(page.getByText("2 addresses look misspelled")).toBeVisible();
  await expect(page.getByText("tom.reid@gmial.com, probably tom.reid@gmail.com")).toBeVisible();
  await shot(page, "check-bulk");
  await page.getByRole("button", { name: "Fix all 2" }).click();
  await expect(page.getByText("3 will get it, 1 won't")).toBeVisible();
  await expect(page.getByText("look misspelled")).toHaveCount(0);
  await page.keyboard.press("Escape");

  const [p] = await db`select id from outbound_prospects where organization_id = ${org} and company = 'Old Mill Roofing'`;
  await page.goto(`/outbound/prospects/${p.id}`);
  await expect(page.getByText("can't get email").first()).toBeVisible();
  await page.getByText("can't get email").first().scrollIntoViewIfNeeded();
  await shot(page, "check-prospect");

  // A visitor on the agency's form.
  await db`insert into outbound_pages (organization_id, kind, name, slug, live, style, form) values (${org}, 'form', 'Ask us', 'ask-us-check', true, ${db.json({ look: "light", type: "slab", accent: "#0f5e6b" })}, ${db.json({ fields: [{ id: "name1", kind: "name", label: "Your name", required: true, options: [], saveTo: "" }, { id: "mail1", kind: "email", label: "Email", required: true, options: [], saveTo: "" }], button: "Send it", consent: "", after: "thanks", thanksTitle: "Thanks, we'll write back", thanksBody: "", nextPageId: "", bookingId: "", url: "" })})`;
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const g = await ctx.newPage();
  await g.goto("/l/ask-us-check");
  await g.getByLabel("Email").fill("Visitor@gmial.com");
  await g.getByLabel("Your name").fill("Vic Visitor");
  const offer = g.getByRole("button", { name: "Did you mean Visitor@gmail.com?" });
  await expect(offer).toBeVisible();
  await g.screenshot({ path: `${process.env.SHOTS ?? "test-results"}/check-form-phone.png` });
  await offer.click();
  await expect(g.getByLabel("Email")).toHaveValue("Visitor@gmail.com");
  await expect(offer).toHaveCount(0);
  await ctx.close();

  // And a plain form that keeps its own values.
  await page.goto("/customers");
  await page.getByRole("button", { name: "New customer" }).first().click();
  await page.getByLabel("First name").fill("Ada");
  await page.getByLabel("Last name").fill("Gallant");
  await page.getByLabel("Email", { exact: true }).fill("ada@outlok.com");
  await page.getByLabel("Email", { exact: true }).blur();
  await page.getByRole("button", { name: "Did you mean ada@outlook.com?" }).click();
  await shot(page, "check-customer");
  await page.getByRole("button", { name: /^(Save|Add|Create) customer/ }).click();
  await expect.poll(async () => (await db`select email from customers where organization_id = ${org}`)[0]?.email).toBe("ada@outlook.com");
});
