import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

// The made-up website is on another local address, which Chrome would otherwise ask about.
test.use({ actionTimeout: 15_000, launchOptions: { executablePath: "/opt/pw-browsers/chromium", args: ["--disable-features=LocalNetworkAccessChecks,PrivateNetworkAccessSendPreflights,BlockInsecurePrivateNetworkRequests"] } });

test("an ad's landing page, made in Squall or by somebody's own AI, sends real leads", async ({ page, browser }) => {
  test.setTimeout(170_000);
  const org = await signUpAgency(page, { name: "Lana Lander", email: "lana@landing.test", password: "landing-pass-12345" }, "Lander Washes");
  await db`update organizations set industries = '{exterior_cleaning}', phone = '(902) 555-0100' where id = ${org}`;
  let html = "";
  const server = createServer((_, res) => res.writeHead(200, { "content-type": "text/html; charset=utf-8" }).end(html)).listen(0, "127.0.0.1");
  await new Promise((r) => server.once("listening", r));
  const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  const lead = async (name: string) => (await db`select l.*, s.key as source from leads l left join lead_sources s on s.id = l.source_id where l.organization_id = ${org} and l.display_name = ${name}`)[0];
  const picture = path.join(__dirname, "house.png");
  try {
    // One drawn by Squall.
    await page.route("https://lander.test/house.png", (r) => r.fulfill({ path: picture }));
    await page.goto("/settings/forms");
    await expect(page.getByText("No landing pages yet")).toBeVisible();
    await shot(page, "landing-list-empty");
    await page.getByRole("button", { name: "New landing page" }).click();
    await page.waitForURL(/\/settings\/forms\/[0-9a-f-]{36}$/);
    await page.getByLabel("Headline").fill("House wash and windows, $75 off in May");
    await page.getByLabel("In a sentence or two").fill("One visit for the siding, soffits and every window outside. We work across Queens County.");
    await page.getByLabel(/What's included/).fill("Soft wash that's safe for vinyl\nWindows and frames by hand\nWe rinse your plants before and after");
    await page.getByLabel("Small print").fill("For homes up to two storeys, booked by May 31.");
    await page.getByLabel("Picture address").fill("https://lander.test/house.png");
    await page.getByLabel("What the picture shows").fill("A clean white house");
    await expect(page.getByRole("heading", { name: "House wash and windows, $75 off in May" })).toBeVisible();
    await page.getByRole("button", { name: "Save page" }).click();
    await expect(page.getByText("Page saved")).toBeVisible();
    await shot(page, "landing-builder");
    const code = await page.locator("pre").filter({ hasText: "data-crm-form" }).first().innerText();
    html = `<!doctype html><meta name="viewport" content="width=device-width"><body style="margin:0;font-family:Georgia,serif;color:#20303a;background:#fff"><main style="max-width:1120px;margin:0 auto;padding:40px 20px">${code}</main><script>window.sent=[];window.fbq=function(){window.sent.push([].slice.call(arguments).join(" "))}</script>`;
    const v = await (await browser.newContext({ viewport: { width: 1280, height: 800 } })).newPage();
    const errors: string[] = [];
    v.on("pageerror", (e) => errors.push(e.message));
    await v.route("https://lander.test/house.png", (r) => r.fulfill({ path: picture }));
    await v.goto(`${url}?utm_source=ig&utm_campaign=May%20wash`);
    await expect(v.getByRole("heading", { name: "House wash and windows, $75 off in May" })).toBeVisible();
    await expect(v.getByRole("link", { name: "(902) 555-0100" })).toHaveAttribute("href", "tel:9025550100");
    await shot(v, "landing-on-site");
    await v.getByLabel("Your name").fill("Ivy Instagram");
    await v.getByLabel("Phone").fill("902-555-0181");
    await v.getByLabel("How did you hear about us?").selectOption("A friend or neighbour");
    await v.getByRole("button", { name: "Get my quote" }).click();
    await expect(v.getByText(/Thanks!/)).toBeVisible();
    await expect(v.getByRole("heading", { name: "House wash and windows, $75 off in May" })).toBeVisible();
    expect(await v.evaluate("window.sent")).toEqual(["track Lead"]);
    // The ad gets the credit, and what they said is kept beside it.
    expect(await lead("Ivy Instagram")).toMatchObject({ source: "instagram", utm_campaign: "May wash", heard_about: "A friend or neighbour" });

    // At its own address, and in a frame on a site that only allows those.
    const [f] = await db`select id, public_id from web_forms where organization_id = ${org}`;
    const base = new URL(page.url()).origin;
    await v.goto(`${base}/f/${f.public_id}`);
    await expect(v.getByText("Lander Washes", { exact: true })).toBeVisible();
    await shot(v, "landing-hosted");
    html = `<!doctype html><meta name="viewport" content="width=device-width"><body><div data-crm-form="${f.public_id}" data-mode="iframe"></div><script src="${base}/embed.js" async></script>`;
    await v.goto(url);
    const frame = v.frameLocator("iframe");
    await frame.getByLabel("Your name").fill("Fran Frame");
    await frame.getByLabel("Phone").fill("902-555-0182");
    await expect.poll(async () => (await v.locator("iframe").boundingBox())!.height).toBeGreaterThan(700);
    await frame.getByRole("button", { name: "Get my quote" }).click();
    await expect(frame.getByText(/Thanks!/)).toBeVisible();
    expect((await lead("Fran Frame")).heard_about).toBeNull();
    expect((await db`select page_url from form_submissions where lead_id = ${(await lead("Fran Frame")).id}`)[0].page_url).toBe(url);

    // A second offer starts from the first.
    await page.getByRole("button", { name: "Copy for another offer" }).click();
    await page.waitForURL((u) => /forms\/[0-9a-f-]{36}$/.test(u.pathname) && !u.pathname.endsWith(f.id as string));
    await expect(page.getByLabel("Form name (internal)")).toHaveValue("Ad landing page (copy)");

    // One their own AI designs, with questions Squall has never seen.
    await page.goto("/settings/forms");
    await page.getByRole("button", { name: "Let my AI design one" }).click();
    await page.waitForURL(/\/settings\/forms\/[0-9a-f-]{36}$/);
    await page.getByLabel("What's the offer?").fill("Gutter cleaning for $99 until the leaves are down.");
    const told = page.locator("pre").filter({ hasText: "THE OFFER" });
    await expect(told).toContainText("Gutter cleaning for $99 until the leaves are down.");
    await page.getByRole("button", { name: "Save page" }).click();
    await expect(page.getByText("Page saved")).toBeVisible();
    await shot(page, "landing-ai");
    // The example in the instructions is run as it's written, on a page of another site.
    const example = (await told.innerText()).match(/const res = await fetch[\s\S]*?const result = await res\.json\(\);/)![0].replace('name: "..."', 'name: "Ada Aipage"').replace('phone: "..."', 'phone: "902-555-0183"');
    html = `<!doctype html><title>Gutters</title><input id="h" hidden><p id="out"></p><script type="module">const hiddenField=document.getElementById("h");${example};document.getElementById("out").textContent=result.ok?"sent: "+result.message:JSON.stringify(result);</script>`;
    await v.goto(url);
    await expect(v.locator("#out")).toContainText("sent: Thanks!");
    const ada = await lead("Ada Aipage");
    expect(ada).toMatchObject({ source: "google", heard_about: "Google", phone: "902-555-0183" });
    await page.goto(`/leads/${ada.id}`);
    await expect(page.getByText("How many storeys is your home?: 2")).toBeVisible();
    await expect(page.getByText("Heard about you from")).toBeVisible();
    await shot(page, "landing-lead");
    await page.goto("/settings/forms");
    await expect(page.getByRole("cell", { name: "Your AI" })).toBeVisible();
    await shot(page, "landing-list");
    expect(errors).toEqual([]);
  } finally {
    server.close();
  }
});
