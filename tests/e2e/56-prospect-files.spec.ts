import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

const PDF = Buffer.from("%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\ntrailer<</Root 1 0 R>>");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

test("keep files with a prospect, attach one, and share one with a link", async ({ page, request }) => {
  test.setTimeout(150_000);
  const org = await signUpAgency(page, { name: "Fay Files", email: "fay@files.test", password: "files-pass-1234" }, "Files Agency");
  await db`update organizations set address_line1 = '1 Main St', city = 'Charlottetown' where id = ${org}`;
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, email, phone, region, consent_basis, consent_note, consent_at) values (${org}, 'Harbour Roofing', 'Hana Lee', 'hana@files.test', '9025550196', 'NS', 'express', 'Said yes on the call', now()) returning id`;

  await page.goto(`/outbound/prospects/${p.id}`);
  await page.locator('input[type=file][aria-label="Add files"]').setInputFiles([{ name: "Roof photo.png", mimeType: "image/png", buffer: PNG }, { name: "Quote for the new roof.pdf", mimeType: "application/pdf", buffer: PDF }]);
  await expect(page.getByRole("link", { name: "Roof photo.png" })).toBeVisible();
  const quote = page.getByRole("link", { name: "Quote for the new roof.pdf" });
  expect((await page.request.get((await quote.getAttribute("href"))!)).headers()["content-type"]).toBe("application/pdf");

  await page.getByRole("button", { name: "Email", exact: true }).click();
  await page.getByLabel("Subject").fill("Your quote");
  await page.getByLabel("Message", { exact: true }).fill("Hi {{first_name}}, the quote is on this email.");
  await page.getByLabel("Attach one of their files").selectOption({ label: "Quote for the new roof.pdf" });
  await page.locator('input[type=file][aria-label="Attach from this device"]').setInputFiles({ name: "Warranty.pdf", mimeType: "application/pdf", buffer: PDF });
  const attached = page.getByRole("list", { name: "Attached files" });
  await expect(attached.getByRole("listitem")).toHaveCount(2);
  await attached.scrollIntoViewIfNeeded();
  await shot(page, "files-compose");
  await page.getByRole("button", { name: "Take Warranty.pdf off" }).click();
  await page.getByRole("button", { name: "Send later" }).click();
  await page.getByRole("button", { name: "Schedule", exact: true }).click();
  await expect(page.getByText(/^Email for .*with Quote for the new roof\.pdf/)).toBeVisible();
  await page.getByRole("link", { name: "Warranty.pdf" }).scrollIntoViewIfNeeded();
  await shot(page, "files-card");
  page.on("dialog", (d) => d.accept());
  await page.getByRole("button", { name: "More for Quote for the new roof.pdf" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByText(/waiting to go out has this file/)).toBeVisible();
  await page.getByRole("button", { name: "More for Warranty.pdf" }).click();
  await page.getByRole("menuitem", { name: "Delete" }).click();
  await expect(page.getByRole("link", { name: "Warranty.pdf" })).toHaveCount(0);

  await page.goto("/outbound/messages");
  await page.getByRole("button", { name: "New link" }).click();
  await page.getByLabel("Name").fill("Price list");
  await shot(page, "files-link-new");
  await page.locator('input[type=file][aria-label="Open a file instead"]').setInputFiles({ name: "Prices 2027.pdf", mimeType: "application/pdf", buffer: PDF });
  await expect(page.getByText("Prices 2027.pdf")).toBeVisible();
  await shot(page, "files-link");
  await page.getByRole("button", { name: "Save link" }).click();
  await expect(page.getByText("Opens Prices 2027.pdf")).toBeVisible();
  const [l] = await db`select code from outbound_links where organization_id = ${org}`;
  // Somebody who isn't signed in.
  const got = await request.get(`/go/${l.code}`, { headers: { "user-agent": "Mozilla/5.0 (iPhone)" } });
  expect(got.status()).toBe(200);
  expect(got.url()).toContain("/file/");
  expect(got.headers()["content-type"]).toBe("application/pdf");
  await page.reload();
  await expect(page.getByText("1 tap", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Edit" }).click();
  await page.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByText("Opens Prices 2027.pdf")).toHaveCount(0);
  expect((await request.get(got.url())).status()).toBe(404);
});
