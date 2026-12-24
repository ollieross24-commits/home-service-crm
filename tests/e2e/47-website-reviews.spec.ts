import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { expect, test } from "@playwright/test";
import { shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("a happy customer's words end up on the business's own website, once the business picks them", async ({ page, browser }) => {
  test.setTimeout(150_000);
  await signUpAgency(page, { name: "Wanda Wall", email: "wanda@wall.test", password: "wall-pass-1234" }, "Wall Washing");
  await page.goto("/reviews");
  await page.getByRole("button", { name: "On your website" }).click();
  await page.getByRole("switch", { name: "Show reviews on my website" }).click();
  const code = await page.getByRole("textbox", { name: "Code for your website" }).inputValue();
  const wall = new URL(await page.getByRole("textbox", { name: "Or share a link to them" }).inputValue()).pathname;
  await shot(page, "wall-dialog");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Link and QR code" }).click();
  const link = new URL(await page.getByLabel("Your rating link").inputValue()).pathname;
  await page.keyboard.press("Escape");

  const ctx = await browser.newContext();
  const visitor = await ctx.newPage();
  const say = async (stars: number, words: string, name: string) => {
    await visitor.goto(link);
    await visitor.getByRole("radio", { name: new RegExp(`^${stars} stars`) }).click();
    await visitor.waitForURL(/\/rate\/[A-Za-z0-9_-]{16}$/);
    await visitor.getByLabel("A few words for Wall Washing's website").fill(words);
    await visitor.getByLabel("Name to show").fill(name);
    await shot(visitor, "wall-words");
    await visitor.getByRole("button", { name: "Send, and yes, you can show it" }).click();
    await expect(visitor.getByRole("button", { name: "Take it back" })).toBeVisible();
  };
  await say(5, "They showed up on time, did every window twice, and left the garden exactly how they found it. We've booked them for spring.", "Dana S.");
  await say(4, "Fair price and friendly.", "Omar K.");
  await say(5, "<b>Best</b> crew in town", "Lee P.");
  await shot(visitor, "wall-sent");

  await page.goto("/reviews?show=words");
  for (const n of ["Dana S.", "Omar K.", "Lee P."]) {
    await page.getByRole("switch", { name: `Show what ${n} wrote on your website` }).click();
    await expect(page.getByRole("switch", { name: `Show what ${n} wrote on your website` })).toBeChecked();
  }
  await shot(page, "wall-pick");

  // Somebody else's website, with the one line on it.
  const src = code.replace(/src="[^"]*(\/reviews\.js)"/, `src="${new URL(page.url()).origin}$1"`);
  const html = `<!doctype html><meta name="viewport" content="width=device-width"><style>body{font-family:Georgia;margin:24px;background:#f6efe2}li{display:none!important}</style><h1>Wall Washing</h1><p>What people say</p>${src}<footer>Call us</footer>`;
  const site = createServer((_, res) => res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html));
  await new Promise<void>((done) => site.listen(0, "127.0.0.1", done));
  await visitor.goto(`http://127.0.0.1:${(site.address() as AddressInfo).port}/`);
  const frame = visitor.frameLocator("iframe[title='Customer reviews']");
  await expect(frame.getByText("Fair price and friendly.")).toBeVisible();
  await expect(frame.getByText("<b>Best</b> crew in town")).toBeVisible();
  await expect(frame.getByText("from 3 ratings")).toBeVisible();
  await expect.poll(async () => (await visitor.locator("iframe").boundingBox())!.height).toBeGreaterThan(150);
  await shot(visitor, "wall-site");

  await visitor.goto(wall);
  await expect(visitor.getByRole("heading", { name: "What customers say about Wall Washing" })).toBeVisible();
  await shot(visitor, "wall-page");
  await ctx.close();
  site.close();
});
