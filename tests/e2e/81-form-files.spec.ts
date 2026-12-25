import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

const PDF = Buffer.from("%PDF-1.4\n1 0 obj\n<<>>\nendobj\ntrailer\n<<>>\n%%EOF");
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==", "base64");
const pdf = (name: string) => ({ name, mimeType: "application/pdf", buffer: PDF });
const png = (name: string) => ({ name, mimeType: "image/png", buffer: PNG });

test("a form takes photos and files, and they land on the prospect", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Faye Forms", email: "faye@formfiles.test", password: "formfiles-pass-123" }, "Harbour Growth");
  await page.goto("/outbound/pages");
  await page.getByRole("link", { name: "New client form" }).click();
  await page.getByRole("tab", { name: "Form" }).click();
  await page.getByRole("button", { name: "Add a question" }).click();
  await page.getByRole("menuitem", { name: "Photos or files" }).click();
  await expect(page.getByText(/Takes up to 5 PDFs or pictures/)).toBeVisible();
  await page.getByLabel("Question", { exact: true }).fill("Your price list");
  await page.getByRole("checkbox", { name: "They have to answer it" }).click();
  await shot(page, "ff-editor");
  await page.getByRole("switch", { name: "Live" }).click();
  await expect(page.getByText("It's live", { exact: true })).toBeVisible();
  const [{ slug }] = await db`select slug from outbound_pages where organization_id = ${org}`;

  const ctx = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const g = await ctx.newPage();
  const errors: string[] = [];
  g.on("pageerror", (e) => errors.push(e.message));
  await g.goto(`/l/${slug}`);
  await g.getByLabel(/^Your name/).fill("Gail Guest");
  await g.getByLabel(/^Business name/).fill("Gail's Gutters");
  await g.getByLabel(/^Email/).fill("gail@formfiles9.test");
  await g.getByRole("button", { name: "Next" }).click();
  await g.getByLabel(/^Which services/).fill("Gutters and siding, around Summerside");
  await g.getByRole("button", { name: "Next" }).click();
  await expect(g.getByText("Step 3 of 3")).toBeVisible();
  await shot(g, "ff-empty");

  const photos = g.getByRole("group", { name: "Photos of your work" });
  const prices = g.getByRole("group", { name: "Your price list" });
  await g.getByRole("button", { name: "Send" }).click();
  await expect(prices.getByRole("alert")).toHaveText("Add a file");
  await expect(prices.getByRole("button", { name: "Choose files" })).toBeFocused();
  // Six where five fit, one of them far too big.
  await photos.locator("input").setInputFiles([png("Front.png"), png("Back.png"), { name: "Everything.pdf", mimeType: "application/pdf", buffer: Buffer.concat([PDF, Buffer.alloc(4.3 * 1024 * 1024)]) }]);
  await expect(photos.getByRole("alert")).toContainText("Everything.pdf is over 4 MB, so it wasn't added.");
  await expect(photos.getByRole("listitem")).toHaveCount(2);
  await photos.getByRole("button", { name: "Remove Back.png" }).click();
  await expect(photos.getByRole("listitem")).toHaveCount(1);
  // One that isn't what it says stops the form, and nothing arrives by half.
  await prices.locator("input").setInputFiles([{ name: "Prices.pdf", mimeType: "application/pdf", buffer: Buffer.from("MZ not a pdf") }]);
  await shot(g, "ff-filled");
  await g.getByRole("button", { name: "Send" }).click();
  await expect(prices.getByRole("alert")).toContainText("Prices.pdf didn't go. Send a PDF or a picture");
  await expect(g.getByText("One of your files didn't go, so nothing was sent yet.")).toBeVisible();
  await shot(g, "ff-refused");
  expect(await db`select id from outbound_submissions where organization_id = ${org}`).toHaveLength(0);
  await prices.getByRole("button", { name: "Remove Prices.pdf" }).click();
  await prices.locator("input").setInputFiles([pdf("Prices 2026.pdf")]);
  await g.getByRole("button", { name: "Send" }).click();
  await expect(g.getByText("Thanks, that's what we need")).toBeVisible();
  expect(errors).toEqual([]);
  // The photo that already arrived on the first try wasn't sent again.
  expect((await db`select filename, entity_type from files where organization_id = ${org} order by filename`).map((f) => [f.filename, f.entity_type])).toEqual([["Front.png", "prospect"], ["Prices 2026.pdf", "prospect"]]);
  await ctx.close();

  // The team opens them from the answer and from the prospect.
  await page.reload();
  await page.getByRole("tab", { name: "Answers" }).click();
  const link = page.getByRole("link", { name: "Prices 2026.pdf" });
  await expect(link).toBeVisible();
  await shot(page, "ff-answers");
  expect((await page.request.get((await link.getAttribute("href"))!)).headers()["content-type"]).toBe("application/pdf");
  await page.getByRole("link", { name: "Gail Guest" }).click();
  await expect(page.getByText("From a form", { exact: true })).toHaveCount(2);
  await expect(page.getByText(/^1 KB, .* for: Your price list$/)).toBeVisible();
  await page.getByText("From a form", { exact: true }).first().scrollIntoViewIfNeeded();
  await shot(page, "ff-prospect");
});
