import { expect, test, type Page } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

/** A drawn website, big and noisy enough to be kept as WebP, which not every mail app can show. */
async function drawSite(page: Page): Promise<Buffer> {
  const url = await page.evaluate(() => {
    const c = document.createElement("canvas");
    [c.width, c.height] = [1600, 1000];
    const g = c.getContext("2d")!;
    const rect = (f: string, x: number, y: number, w: number, h: number) => ((g.fillStyle = f), g.fillRect(x, y, w, h));
    rect("#f5f7f8", 0, 0, 1600, 1000);
    rect("#17324a", 0, 0, 1600, 110);
    rect("#ffffff", 70, 38, 260, 34);
    for (let i = 0; i < 900; i++) rect(`rgb(${70 + ((i * 37) % 60)},${105 + ((i * 53) % 60)},${130 + ((i * 71) % 50)})`, (i % 45) * 36, 110 + Math.floor(i / 45) * 21, 36, 21);
    g.fillStyle = "#ffffff";
    g.font = "700 84px sans-serif";
    g.fillText("Roofs that outlast storms", 90, 310);
    rect("#f0b23c", 90, 380, 330, 84);
    for (const x of [90, 580, 1070]) rect("#dfe6ea", x, 600, 440, 320);
    const noise = g.getImageData(0, 110, 1600, 420);
    for (let i = 0, r = 7; i < noise.data.length; i++) if (i % 4 < 3) noise.data[i] = Math.max(0, noise.data[i] - ((r = (r * 48271) % 2147483647) % 14));
    g.putImageData(noise, 0, 110);
    return c.toDataURL("image/png");
  });
  return Buffer.from(url.split(",")[1], "base64");
}

test("put a picture in an email, see it, change it, and use it again in one to many", async ({ page }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Mia Mail", email: "mia@mailpic.test", password: "mail-pictures-123" }, "Harbour Mail");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await db`update organizations set address_line1 = '1 Main St', city = 'Halifax', branding = '{"primaryColor":"#17324a","emailLook":"logo"}' where id = ${org}`;
  const [p] = await db`insert into outbound_prospects (organization_id, company, contact_name, email, phone, consent_basis, consent_note, consent_at) values (${org}, 'Harbour Roofing', 'Hana Lee', 'hana@harbour.test', '9025550143', 'express', 'Said yes on the call', now()) returning id`;

  await page.goto(`/outbound/prospects/${p.id}`);
  await page.getByRole("button", { name: "Email", exact: true }).click();
  const box = page.getByLabel("Message", { exact: true });
  await page.getByLabel("Subject").fill("A new look for {{company}}");
  await box.fill("Hi {{first_name}},\n\nI drew up what your site could look like.");
  await page.getByRole("button", { name: "Add a picture" }).click();
  await page.getByLabel("New picture").setInputFiles({ name: "Homepage idea.png", mimeType: "image/png", buffer: await drawSite(page) });
  const maker = page.getByRole("group", { name: "Picture", exact: true });
  await maker.getByLabel("What it shows").fill("Your new homepage");
  await expect(maker.getByLabel("What it shows")).toBeFocused();
  await maker.getByLabel("A tap on it opens").selectOption({ label: "A web address" });
  await expect(maker.getByRole("button", { name: "Add it" })).toBeDisabled();
  await maker.getByLabel("Web address").fill("example.com/idea");
  await maker.scrollIntoViewIfNeeded();
  await shot(page, "mailpic-maker");
  await maker.getByLabel("Web address").press("Enter");
  await expect(box).toHaveValue(/look like\.\n\n\[!\[Your new homepage\]\(picture:[0-9a-f-]{36}\)\]\(https:\/\/example\.com\/idea\)\n\n$/);
  // Kept as WebP for pages, and as a JPEG for emails.
  const [pic] = await db`select id, type, mail_width, mail_height, left(mail, 4) as mail from outbound_images where organization_id = ${org}`;
  expect(pic).toMatchObject({ type: "image/webp", mail_width: 1200, mail_height: 750, mail: "/9j/" });

  const strip = page.getByRole("list", { name: "Pictures in this message" });
  await expect(strip.getByText("Your new homepage")).toBeVisible();
  await shot(page, "mailpic-strip");
  await strip.getByRole("button", { name: "Change the picture Your new homepage" }).click();
  await expect(maker.getByLabel("Web address")).toHaveValue("https://example.com/idea");
  await maker.getByLabel("What it shows").fill("Your new homepage, on a laptop");
  await maker.getByLabel("A tap on it opens").selectOption({ label: "Nothing" });
  await maker.getByRole("button", { name: "Done" }).click();
  await expect(box).toHaveValue(/\n\n!\[Your new homepage, on a laptop\]\(picture:[0-9a-f-]{36}\)\n\n$/);

  await page.getByRole("button", { name: "Preview" }).click();
  const seen = page.getByRole("group", { name: "Preview" });
  const img = seen.frameLocator("iframe").getByRole("img", { name: "Your new homepage, on a laptop" });
  await expect(img).toBeVisible();
  await expect.poll(() => img.evaluate((i: HTMLImageElement) => i.naturalWidth)).toBe(1200);
  await shot(page, "mailpic-preview");
  await seen.getByRole("button", { name: "Keep writing" }).click();
  await page.getByRole("button", { name: "Save to use again" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  // It can't go in a text, and says why before anything leaves.
  await page.getByRole("button", { name: "Text", exact: true }).click();
  await expect(strip).toBeVisible();
  await strip.getByRole("button", { name: /Take out the picture/ }).click();
  await expect(strip).toBeHidden();
  await expect(box).not.toHaveValue(/picture:/);

  // One to many, from the library this time.
  await page.goto("/outbound/prospects");
  await page.getByLabel("Select this page").click();
  await page.getByLabel("What to change").selectOption({ label: "Send an email or text" });
  const dialog = page.getByRole("dialog", { name: /./ }).first();
  await dialog.getByLabel("Subject").fill("Hello");
  await dialog.getByLabel("Message", { exact: true }).fill("Hi {{first_name}}");
  await dialog.getByRole("button", { name: "Add a picture" }).click();
  await page.getByRole("dialog", { name: "Choose a picture" }).getByRole("button", { name: "Homepage idea" }).click();
  await expect(page.getByRole("dialog", { name: "Choose a picture" })).toBeHidden();
  await expect(maker.getByLabel("What it shows")).toBeFocused();
  await shot(page, "mailpic-bulk");
  await maker.getByRole("button", { name: "Add it" }).click();
  await dialog.getByRole("button", { name: "Preview" }).click();
  await expect(dialog.frameLocator("iframe").locator("strong")).toHaveText("Harbour Mail");
  await expect(dialog.frameLocator("iframe").locator("img")).toHaveAttribute("width", "540");
  await shot(page, "mailpic-card");

  // The library knows a saved email uses it.
  await page.goto("/outbound/pages/pictures");
  await page.getByRole("button", { name: /Homepage idea/ }).click();
  await expect(page.getByRole("dialog").getByText("Saved email")).toBeVisible();
  await expect(page.getByText("You can delete it once nothing uses it.")).toBeVisible();
  await shot(page, "mailpic-library");
  expect(errors).toEqual([]);
});
