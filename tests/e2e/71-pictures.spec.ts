import { expect, test, type Page } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

/** A drawn scene as a real PNG, different for each set of colours. */
async function draw(page: Page, [sky, ground, thing]: [string, string, string], w = 1600, h = 1000): Promise<Buffer> {
  const url = await page.evaluate(
    ([sky, ground, thing, w, h]) => {
      const c = document.createElement("canvas");
      [c.width, c.height] = [w as number, h as number];
      const g = c.getContext("2d")!;
      const rect = (f: string, x: number, y: number, a: number, b: number) => ((g.fillStyle = f), g.fillRect(x * c.width, y * c.height, a * c.width, b * c.height));
      rect(sky as string, 0, 0, 1, 1);
      rect(ground as string, 0, 0.68, 1, 0.32);
      rect(thing as string, 0.22, 0.4, 0.5, 0.32);
      rect("#ffffff", 0.6, 0.46, 0.1, 0.12);
      return c.toDataURL("image/png");
    },
    [sky, ground, thing, w, h] as const,
  );
  return Buffer.from(url.split(",")[1], "base64");
}
const file = (name: string, buffer: Buffer) => ({ name, mimeType: "image/png", buffer });

test("fill the picture library, use one on a page and in a post, and clear out the rest", async ({ page }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Pia Picture", email: "pia@picture.test", password: "pictures-pass-123" }, "Harbour Pictures");
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.goto("/outbound/pages");
  await page.getByRole("link", { name: "Pictures" }).click();
  await expect(page.getByText("No pictures yet")).toBeVisible();
  await shot(page, "pictures-empty");

  const van = await draw(page, ["#b9d3e6", "#8d9a7b", "#2f5673"]);
  await page.getByLabel("Add pictures").setInputFiles([
    file("Van_in the driveway.png", van),
    file("Roof after the storm.png", await draw(page, ["#d9c7ae", "#6f6257", "#9a4b32"])),
    file("Logo tall.png", await draw(page, ["#f4f1e8", "#f4f1e8", "#1f3d36"], 700, 1200)),
    file("Desk with call log.png", await draw(page, ["#e8e2d6", "#a7855f", "#33312e"])),
    file("notes.png", Buffer.from("not a picture at all")),
  ]);
  await expect(page.getByText("4 pictures added")).toBeVisible();
  await expect(page.getByText(/notes\.png: We couldn't read that picture/)).toBeVisible();
  await expect(page.getByRole("button", { name: /Van in the driveway/ })).toBeVisible();
  // A small copy is kept, so the list doesn't load full pictures.
  const [{ n }] = await db`select count(*)::int n from outbound_images where organization_id = ${org} and small is not null and length(small) < length(data) + 40`;
  expect(n).toBe(4);
  await page.getByLabel("Add pictures").setInputFiles(file("same again.png", van));
  await expect(page.getByText("You already had that picture")).toBeVisible();

  await page.getByRole("button", { name: /Van in the driveway/ }).click();
  await page.getByLabel("What it shows").fill("A blue service van in a driveway");
  await page.getByRole("dialog").getByRole("button", { name: "Save" }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();

  // On a page: pick it from the library, and what it shows comes along.
  await page.goto("/outbound/pages/new?from=review");
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByLabel("Name", { exact: true }).fill("Storm check");
  await page.getByRole("tab", { name: "Sections" }).click();
  await page.getByRole("button", { name: /^Opening/ }).click();
  await page.getByLabel("Beside it").selectOption({ label: "A picture" });
  await page.getByRole("button", { name: "Choose from yours" }).click();
  const dlg = page.getByRole("dialog");
  await expect(dlg.getByRole("listitem")).toHaveCount(4);
  await expect.poll(() => dlg.locator("img").evaluateAll((all) => all.every((i) => (i as HTMLImageElement).naturalWidth > 0))).toBe(true);
  await shot(page, "pictures-picker");
  await dlg.getByLabel("Search pictures").fill("boat");
  await expect(dlg.getByText("No picture like that")).toBeVisible();
  await dlg.getByLabel("Search pictures").fill("blue van");
  await dlg.getByRole("button", { name: "Van in the driveway" }).click();
  await expect(dlg).toBeHidden();
  await expect(page.getByLabel("What the picture shows")).toHaveValue("A blue service van in a driveway");
  await shot(page, "pictures-in-page");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => (await db`select count(*)::int n from outbound_pages where organization_id = ${org}`)[0].n).toBe(1);

  // In a post: with words already there, typing goes on after the picture.
  await page.goto("/outbound/blog");
  await page.getByRole("link", { name: "Answer a question you always get" }).click();
  const box = page.getByLabel("Post", { exact: true });
  await box.fill("Look at this one.");
  await box.evaluate((el: HTMLTextAreaElement) => el.setSelectionRange(el.value.length, el.value.length));
  await page.getByRole("button", { name: "Picture in the post" }).click();
  await dlg.getByRole("button", { name: "Van in the driveway" }).click();
  await expect(dlg).toBeHidden();
  await page.keyboard.type("Parked right outside.");
  await expect(box).toHaveValue(/^Look at this one\.\n\n!\[A blue service van in a driveway\]\(picture:[0-9a-f-]{36}\)\n\nParked right outside\.$/);
  // Closing without picking puts you back on the button.
  await page.getByRole("button", { name: "Picture in the post" }).click();
  await expect(dlg.getByRole("listitem")).toHaveCount(4);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Picture in the post" })).toBeFocused();

  await page.goto("/outbound/pages/pictures");
  await db`update outbound_images set created_at = created_at - interval '3 days' where organization_id = ${org} and name <> 'Logo tall'`;
  await page.reload();
  await shot(page, "pictures-library");
  await page.getByRole("button", { name: /Van in the driveway/ }).click();
  await expect(dlg.getByRole("link", { name: "Storm check" })).toBeVisible();
  await expect(dlg.getByRole("button", { name: "Delete" })).toBeHidden();
  await expect.poll(() => dlg.locator("img").evaluate((i) => (i as HTMLImageElement).naturalWidth)).toBeGreaterThan(1000);
  await shot(page, "pictures-details");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Not used (3)" }).click();
  await expect(page.getByRole("button", { name: /Van in the driveway/ })).toBeHidden();
  await expect(page.getByText(/Pictures from the last day are left out/)).toBeVisible();
  await shot(page, "pictures-not-used");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Delete all 2" }).click();
  await expect(page.getByText("2 pictures deleted")).toBeVisible();
  await expect.poll(async () => (await db`select name from outbound_images where organization_id = ${org} order by name`).map((r) => r.name)).toEqual(["Logo tall", "Van in the driveway"]);
  expect(errors).toEqual([]);
});
