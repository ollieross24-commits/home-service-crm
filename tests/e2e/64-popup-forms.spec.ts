import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test, type Page } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

// The made-up website is on another local address, which Chrome would otherwise ask about.
test.use({ actionTimeout: 15_000, launchOptions: { executablePath: "/opt/pw-browsers/chromium", args: ["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,BlockInsecurePrivateNetworkRequests"] } });

const site = (code: string) => `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font-family:Georgia,serif;background:#f7f4ee"><main style="max-width:640px;margin:0 auto;padding:40px 20px"><h1>Gail's Roofing</h1>${"<p>We have looked after roofs on the Island since 1998, and we answer the phone ourselves.</p>".repeat(30)}<p><a href="#quote" data-open-form="MARK">Ask for a quote</a></p></main>${code}`;

test("a form opens over somebody's website, and stays away after", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Pip Popup", email: "pip@popup.test", password: "popup-pass-12345" }, "Popup Agency");
  let html = "";
  const server = createServer((_, res) => res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html)).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const visitor = async () => (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
  const code = (p: Page) => p.locator("pre").filter({ hasText: "data-popup" }).innerText();
  try {
    // A form from Settings, drawn on the page itself.
    await page.goto("/settings/forms");
    await page.getByRole("button", { name: "New form" }).click();
    await page.waitForURL(/\/settings\/forms\/[0-9a-f-]{36}$/);
    const [f] = await db`select public_id from web_forms where organization_id = ${org}`;
    await page.getByLabel("Seconds").fill("1");
    html = site(await code(page)).replace("MARK", f.public_id as string);
    await page.getByText("4. Or open it as a pop-up").scrollIntoViewIfNeeded();
    await shot(page, "popup-settings");
    const v = await visitor();
    const errors: string[] = [];
    v.on("pageerror", (e) => errors.push(e.message));
    await v.goto(url);
    const box = v.getByRole("dialog");
    await expect(box).toBeVisible();
    await expect(box).toBeFocused();
    await v.waitForTimeout(300);
    await shot(v, "popup-form");
    await v.keyboard.press("Escape");
    await expect(box).toBeHidden();
    // Closed, so not again by itself. Asking for it still works.
    await v.reload();
    await v.waitForTimeout(2000);
    await expect(box).toBeHidden();
    await v.getByRole("link", { name: "Ask for a quote" }).click();
    await box.getByLabel("Your name").fill("Vera Visitor");
    await box.getByLabel("Phone").fill("902-555-0177");
    // A stray tap beside it doesn't lose what they wrote.
    await v.mouse.click(10, 400);
    await expect(box).toBeVisible();
    await box.getByRole("button", { name: "Request my quote" }).click();
    await expect(box.getByText(/Thanks/)).toBeVisible();
    await v.mouse.click(10, 400);
    await expect(box).toBeHidden();
    expect(await v.evaluate((k) => localStorage.getItem(`squall-popup-${k}`), f.public_id as string)).toBe("sent");
    expect((await db`select count(*)::int as n from leads where organization_id = ${org}`)[0].n).toBe(1);

    // After scrolling, for somebody new.
    await page.getByLabel("When it opens").selectOption("scroll");
    html = site(await code(page));
    const s = await visitor();
    await s.goto(url);
    await s.waitForTimeout(1200);
    await expect(s.getByRole("dialog")).toBeHidden();
    await s.mouse.wheel(0, 3000);
    await expect(s.getByRole("dialog")).toBeVisible();

    // Leaving through the top of the window.
    await page.getByLabel("When it opens").selectOption("leave");
    html = site(await code(page));
    const l = await visitor();
    await l.goto(url);
    await l.waitForTimeout(3300);
    await l.evaluate(() => document.dispatchEvent(new MouseEvent("mouseout", { clientY: -1, relatedTarget: null })));
    await expect(l.getByRole("dialog")).toBeVisible();

    // A form made under Outbound, from a button.
    await page.goto("/outbound/pages");
    await page.getByRole("link", { name: "A few questions first" }).click();
    await page.getByRole("switch", { name: "Live" }).click();
    await expect(page.getByText("It's live", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "More", exact: true }).click();
    await page.getByRole("menuitem", { name: "Pop-up for a site" }).click();
    await page.getByLabel("When it opens").selectOption("button");
    await page.getByLabel("Words on the button").fill("Get my free check");
    await shot(page, "popup-outbound");
    html = site(await code(page));
    const b = await visitor();
    b.on("pageerror", (e) => errors.push(e.message));
    await b.goto(url);
    await b.getByRole("button", { name: "Get my free check" }).click();
    await expect(b.getByRole("dialog").frameLocator("iframe").getByText("Step 1 of")).toBeVisible();
    await shot(b, "popup-frame");
    await b.getByRole("dialog").getByRole("button", { name: "Close" }).click();
    await expect(b.getByRole("dialog")).toBeHidden();
    await expect(b.getByRole("button", { name: "Get my free check" })).toBeFocused();
    expect(errors).toEqual([]);
  } finally {
    server.close();
  }
});
