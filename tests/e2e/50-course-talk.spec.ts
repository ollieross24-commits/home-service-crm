import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

test("a course's discussion: a stranger asks, the agency lets it through and answers, somebody else finds it helpful", async ({ page, browser }) => {
  test.setTimeout(180_000);
  const org = await signUpAgency(page, { name: "Tara Teacher", email: "tara@talk.test", password: "talking-pass-123" }, "Harbour Growth");
  await page.goto("/outbound/courses");
  await page.getByRole("link", { name: "Free mini course for leads" }).click();
  await page.getByRole("tab", { name: "Settings" }).click();
  await page.getByRole("switch", { name: "Open a discussion" }).click();
  await page.getByLabel("Address").fill("talk-course-e2e");
  await page.getByRole("switch", { name: "On", exact: true }).click();
  await page.waitForURL(/courses\/[0-9a-f-]{36}/);
  const course = page.url().split("?")[0];
  await page.getByRole("tab", { name: "Discussion" }).click();
  await expect(page.getByText("Nothing yet")).toBeVisible();
  await page.getByRole("button", { name: "Write a post" }).click();
  await page.getByLabel("Title", { exact: false }).fill("Say hello");
  await page.locator("#ct-body").fill("Tell us what you do and which calls you miss most.\n\n- Mornings\n- While you're on a roof");
  await shot(page, "talk-write");
  await page.getByRole("dialog").getByRole("button", { name: "Post it" }).click();
  await page.waitForURL(/\/talk\//);

  const join = async (name: string, email: string) => {
    const ctx = await browser.newContext({ baseURL: "http://localhost:3100" });
    const v = await ctx.newPage();
    await v.goto("/learn/talk-course-e2e");
    await v.getByLabel("Your name").fill(name);
    await v.getByLabel("Email").fill(email);
    await v.getByRole("button", { name: "Start the first lesson" }).click();
    await v.waitForURL(/learn\/c\//);
    return v;
  };
  const dana = await join("Dana MacLeod", "dana@talk.test");
  const place = dana.url();
  await expect(dana.getByRole("link", { name: "Discussion (1)" })).toBeVisible();
  await dana.getByRole("link", { name: "Start the first lesson" }).click();
  await dana.getByRole("link", { name: "Something not clear? Ask about this lesson" }).click();
  await expect(dana.getByText("Nobody has written about this lesson yet.")).toBeVisible();
  await expect(dana.getByText("The others see you as Dana M.")).toBeVisible();
  await dana.getByRole("button", { name: "Post it" }).click();
  await expect(dana.getByText("Say what it's about in a few words")).toBeVisible();
  await dana.getByLabel("What's it about?").fill("Do calls from the same person count twice?");
  await dana.getByLabel("Your question or thought").fill("Somebody rang three times on Tuesday while I was on a roof.\nIs that one missed call or three?");
  await shot(dana, "talk-ask");
  await dana.getByRole("button", { name: "Post it" }).click();
  await expect(dana.getByText(/Only you see this post until Harbour Growth says it's OK/)).toBeVisible();
  await shot(dana, "talk-waiting");

  const rory = await join("Rory Roofer", "rory@talk.test");
  await rory.getByRole("link", { name: "Discussion (1)" }).click();
  await expect(rory.getByRole("link", { name: "Say hello" })).toBeVisible();
  await expect(rory.getByText("Do calls from the same person count twice?")).toBeHidden();

  // The agency hears about it, and answers.
  await page.goto("/outbound/courses");
  await expect(page.getByRole("link", { name: "1 post needs you" })).toBeVisible();
  await page.getByRole("link", { name: "1 post needs you" }).click();
  await expect(page.getByText("Waiting for your OK")).toBeVisible();
  await shot(page, "talk-agency-list");
  await page.getByRole("link", { name: "Do calls from the same person count twice?" }).click();
  await page.getByRole("button", { name: "It's OK, show it" }).click();
  await expect(page.getByText("Everybody can see it now")).toBeVisible();
  await page.getByLabel("Your reply").fill("One. Count people, not rings: each of them would have been one job.");
  await page.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(page.getByText("Reply posted")).toBeVisible();
  await expect(page.getByText("1 reply")).toBeVisible();
  await shot(page, "talk-agency-thread");

  await rory.reload();
  await rory.getByRole("link", { name: "Do calls from the same person count twice?" }).click();
  await expect(rory.getByText("Dana M.")).toBeVisible();
  await rory.getByRole("button", { name: "This helped" }).nth(1).click();
  await expect(rory.getByRole("button", { name: "This helped 1" })).toHaveAttribute("aria-pressed", "true");
  await rory.getByLabel("Your reply").fill("Same here, I counted wrong for a month.");
  await rory.getByRole("button", { name: "Reply", exact: true }).click();
  await expect(rory.getByText(/Only you see this reply/)).toBeVisible();
  await shot(rory, "talk-thread");
  await rory.getByRole("button", { name: "Take down" }).click();
  await rory.getByRole("button", { name: "Take it down" }).click();
  await expect(rory.getByText("Same here, I counted wrong for a month.")).toBeHidden();
  await rory.getByRole("link", { name: "Discussion", exact: true }).click();
  await expect(rory.getByText("1 reply")).toBeVisible();
  await shot(rory, "talk-list");
  await dana.goto(place);
  await shot(dana, "talk-course");
  expect((await db`select count(*)::int as n from course_posts where organization_id = ${org}`)[0].n).toBe(3);
});
