import { expect, test, type Page } from "@playwright/test";
import { signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

/** Every link or item in the open menu can be brought into view, and the menu itself never leaves the window. */
async function fitsTheWindow(page: Page, menu: ReturnType<Page["locator"]>, items: ReturnType<Page["locator"]>) {
  await expect(menu).toBeVisible();
  await menu.evaluate((el) => Promise.all(el.getAnimations().map((a) => a.finished)));
  const { width, height } = page.viewportSize()!;
  const box = (await menu.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(width);
  expect(box.y + box.height).toBeLessThanOrEqual(height);
  await items.last().scrollIntoViewIfNeeded();
  await expect(items.last()).toBeInViewport({ ratio: 0.95 });
  await items.first().scrollIntoViewIfNeeded();
  await expect(items.first()).toBeInViewport({ ratio: 0.95 });
}

test("every menu in the top bar stays inside the window", async ({ page }) => {
  test.setTimeout(240_000);
  await signUpAgency(page, { name: "Mia Menu", email: "mia@menus.test", password: "menus-pass-word-1" }, "Menu Agency");
  await page.setViewportSize({ width: 1440, height: 800 });
  await page.goto("/outbound");
  const nav = page.getByRole("navigation", { name: "Main" }).first();

  // On an ordinary laptop everything in Outbound shows at once, in its four sections.
  await nav.getByRole("button", { name: "Outbound" }).hover();
  const panel = page.locator(".topnav-panel");
  await fitsTheWindow(page, panel, panel.getByRole("link"));
  for (const name of ["Calling", "Deals", "Marketing", "Clients"]) await expect(panel.getByRole("list", { name })).toBeVisible();
  expect(await panel.evaluate((el) => el.scrollHeight <= el.clientHeight)).toBe(true);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/outbound-menu.png` });

  // Small and short windows: every menu still fits, and scrolls when it has to.
  for (const size of [{ width: 1440, height: 420 }, { width: 1024, height: 600 }, { width: 1024, height: 360 }]) {
    await page.setViewportSize(size);
    await page.goto("/outbound");
    const triggers = nav.locator("button.topnav-tab");
    await expect(triggers.first()).toBeVisible();
    for (let i = 0; i < (await triggers.count()); i++) {
      await triggers.nth(i).hover();
      await fitsTheWindow(page, panel, panel.getByRole("link"));
      await page.mouse.move(size.width / 2, size.height - 2);
      await page.keyboard.press("Escape");
      await expect(panel).toBeHidden();
    }
    for (const name of [/^Create$/, /^Account menu/, /^Business:/]) {
      await page.getByRole("button", { name }).first().click();
      const menu = page.getByRole("menu");
      await fitsTheWindow(page, menu, menu.getByRole("menuitem"));
      await page.keyboard.press("Escape");
      await expect(menu).toBeHidden();
    }
  }

  // The phone's More sheet uses the same sections.
  await page.setViewportSize({ width: 390, height: 700 });
  await page.goto("/outbound");
  await page.getByRole("button", { name: "More", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "All sections" });
  await expect(sheet.getByRole("list", { name: "Calling" })).toBeVisible();
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/more-sheet.png` });
  await sheet.getByRole("link", { name: "Outbound reports" }).click();
  await page.waitForURL(/\/outbound\/reports/);
});
