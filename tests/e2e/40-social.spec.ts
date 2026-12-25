import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test("social posts: start from a ready-made one, use job photos, plan it, and post it when it's time", async ({ page, context }) => {
  test.setTimeout(170_000);
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  const org = await signUpAgency(page, { name: "Sol Shine", email: "sol@social.test", password: "social-pass-123" }, "Shoreline Washing");
  await db`update organizations set industries = '{exterior_cleaning}' where id = ${org}`;
  const [c] = await db`insert into customers (organization_id, display_name, first_name) values (${org}, 'Dana MacLeod', 'Dana') returning id`;
  const [j] = await db`insert into jobs (organization_id, number, customer_id, title, confirmation_token) values (${org}, 12, ${c.id}, 'House wash', 'e2e-social-job-0001') returning id`;
  await page.goto("/social");
  await expect(page.getByRole("heading", { name: "Start with a post that works for local businesses" })).toBeVisible();
  await shot(page, "so-empty");

  for (const [kind, file] of [["photo_before", "house.png"], ["photo_after", "house.png"]]) {
    const r = await page.evaluate(
      async ({ kind, id, b64 }) => {
        const fd = new FormData();
        fd.set("file", new File([Uint8Array.from(atob(b64), (x) => x.charCodeAt(0))], "p.png", { type: "image/png" }));
        fd.set("kind", kind);
        fd.set("entityType", "job");
        fd.set("entityId", id);
        return (await fetch("/api/files", { method: "POST", body: fd })).status;
      },
      { kind, id: j.id as string, b64: (await import("node:fs")).readFileSync(`tests/e2e/${file}`).toString("base64") },
    );
    expect(r).toBe(200);
  }

  await page.getByRole("link", { name: /^Before and after/ }).click();
  await expect(page.getByLabel("Words", { exact: true })).toHaveValue(/Same \[driveway\], same day/);
  await expect(page.getByText(/^Fill in \[driveway\]/)).toBeVisible();
  await page.getByRole("button", { name: "From a job" }).click();
  await expect(page.getByText("House wash (job 12)")).toBeVisible();
  await shot(page, "so-jobs");
  await page.getByRole("button", { name: "Use before and after as one picture" }).click();
  await expect(page.getByRole("img", { name: "Picture 1" })).toBeVisible();
  await page.getByLabel("Words", { exact: true }).fill("Same siding, same day.\n\nThis one in Stratford hadn't been cleaned in 6 years. It took us 3 hours.\n\nIf yours looks like the first picture, send us a photo and we'll tell you what it costs.");
  await page.getByRole("button", { name: "Instagram" }).click();
  await page.getByRole("button", { name: "X", exact: true }).click();
  await page.getByRole("tab", { name: "X" }).click();
  await page.getByRole("button", { name: "Change the words for X only" }).click();
  await page.getByLabel("Words for X").fill("6 years of green, gone in 3 hours.");
  await page.getByRole("tab", { name: "Instagram" }).click();
  await expect(page.getByText(/Put it in your bio/)).toBeVisible();
  await page.getByRole("radio", { name: "On a day" }).check();
  await shot(page, "so-editor");
  await page.getByRole("button", { name: "Plan it" }).click();
  await page.waitForURL(/\/social\/[0-9a-f-]{36}$/);
  await expect(page.getByRole("main").getByText("Planned", { exact: true })).toBeVisible();
  const id = page.url().split("/").pop()!;

  // Its time comes.
  await db`update social_posts set scheduled_at = now() - interval '5 minutes' where id = ${id}`;
  await page.goto("/social");
  await expect(page.getByRole("heading", { name: "Ready to post" })).toBeVisible();
  await page.getByRole("link", { name: /^Post it: Same siding/ }).click();
  await expect(page.getByRole("main").getByText("Ready to post", { exact: true })).toBeVisible();
  const fb = page.getByRole("region", { name: "Facebook" });
  await expect(fb.getByText(/\/r\/[a-z0-9]{7}/)).toBeVisible();
  await expect(fb.getByRole("link", { name: "Copy words and open Facebook" })).toHaveAttribute("href", "https://www.facebook.com/");
  await expect(page.getByRole("region", { name: "X", exact: true }).getByRole("link")).toHaveAttribute("href", /x\.com\/intent\/post\?text=6%20years/);
  await fb.getByRole("button", { name: "Mark as posted" }).click();
  await expect(page.getByText("Marked as posted. Still to go: Instagram, Google Business Profile and X.")).toBeVisible();
  await shot(page, "so-post");
  for (const n of ["Instagram", "Google Business Profile", "X"]) {
    await page.getByRole("region", { name: n, exact: true }).getByRole("button", { name: "Mark as posted" }).click();
    await expect(page.getByRole("region", { name: n, exact: true }).getByRole("button", { name: "Not posted after all" })).toBeVisible();
  }
  await expect(page.getByRole("button", { name: "Post again" })).toBeVisible();

  // Someone taps the link under the Facebook post and asks for a quote.
  const [l] = await db`select code from tracking_links where organization_id = ${org} and target = 'social:facebook'`;
  await page.request.get(`/r/${l.code}`);

  await page.goto("/social");
  await page.getByRole("button", { name: "Plan several" }).click();
  await shot(page, "so-several");
  await page.getByRole("button", { name: "Plan 6 posts" }).click();
  await expect(page.getByText(/6 posts planned/)).toBeVisible();
  await db`insert into social_posts (organization_id, body, networks) values (${org}, 'Show the new trailer', '["facebook","instagram"]'), (${org}, 'Why we never use bleach on cedar', '["linkedin"]')`;
  await db`update social_posts set scheduled_at = now() - interval '2 hours' where id = (select id from social_posts where organization_id = ${org} and done_at is null and scheduled_at is not null order by scheduled_at limit 1)`;
  await page.goto("/social");
  await expect(page.getByRole("heading", { name: "What your posts brought in" })).toBeVisible();
  await expect(page.getByRole("row", { name: /Facebook 1 0 0/ })).toBeVisible();
  await shot(page, "so-board");
  await page.emulateMedia({ colorScheme: "dark" });
  await page.evaluate(() => document.documentElement.classList.add("dark"));
  await shot(page, "so-dark");
  await page.emulateMedia({ colorScheme: "light" });

  await page.goto("/social/settings");
  await page.getByRole("button", { name: "Facebook" }).first().click();
  await page.getByLabel("Facebook address").fill("https://www.facebook.com/shorelinewashing");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved", { exact: true })).toBeVisible();
  await page.getByLabel("Webhook address").fill("https://10.0.0.1/abcdefghijk");
  await page.getByRole("group", { name: "Where to post" }).last().getByRole("button", { name: "Facebook" }).click();
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText(/Paste the webhook address from Make or Zapier/)).toBeVisible();
  await page.getByLabel("Webhook address").fill("https://hook.us1.make.com/abcdefghijk");
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByText("Make connected").first()).toBeVisible();
  await shot(page, "so-settings");
});
