import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import { db, shot, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

type Asked = { messages: { role: string; content: string }[]; tools?: { function: { name: string } }[] };
const asked: Asked[] = [];
const next = () => {
  const d = new Date();
  return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 5, 1)).toISOString().slice(0, 7);
};
const call = (name: string, args: unknown) => ({ content: null, tool_calls: [{ id: `c${asked.length}`, type: "function", function: { name, arguments: JSON.stringify(args) } }] });

/** Stands in for Cloudflare: answers by what it was asked. */
function answer(b: Asked): Record<string, unknown> {
  const system = b.messages[0].content;
  const last = b.messages.at(-1)!;
  if (system.startsWith("You read a small business's website"))
    return { content: JSON.stringify({ facts: [
      { topic: "prices", fact: "Bungalows start at $180, inside and out.", page: "/" },
      { topic: "guarantee", fact: "They come back within 7 days if a window streaks.", page: "/" },
      { topic: "area", fact: "They work in Charlottetown, Stratford and Cornwall.", page: "/" },
      { topic: "trust", fact: "They have won 14 awards.", page: "/" },
    ] }) };
  if (system.startsWith("You turn what a business owner says"))
    return { content: JSON.stringify({ paces: ["closed", "closed", "slow", "normal", "busy", "peak", "peak", "busy", "normal", "normal", "slow", "slow"], changes: [{ month: next(), kind: "tech", label: "Hire a second tech", qty: 3, said: "Hiring a second tech" }], jobsPerMonth: 25, averageJob: 320, missing: ["How many quotes you win"] }) };
  if (system.startsWith("You explain a revenue forecast")) return { content: JSON.stringify({ summary: "June and July carry your year, and January and February bring in nothing while you're closed. The second tech is what lifts the months after they start.", steps: ["Book June before the second tech starts.", "Fill November with gutter work."] }) };
  if (system.startsWith("You draft a text message")) return { content: "A bungalow starts at $180, inside and out. How many storeys is yours?" };
  if (system.startsWith("You are the assistant")) {
    if (last.role === "tool") return last.content.includes("Dana") ? call("text_customer", { customerId: /"id":"([0-9a-f-]{36})"/.exec(last.content)![1], message: "Hi Dana, it's Clear View. We can fit you in Thursday morning if that still works." }) : { content: "Here's the text to Dana. Have a look before it goes." };
    if (/text dana/i.test(last.content)) return call("search_customers", { query: "Dana" });
    return { content: "You have nothing booked today.\n- Tomorrow is free too\n- **Dana Reid** is waiting for a time" };
  }
  return { content: "Hello" };
}
let server: Server;
test.beforeAll(() => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      const b = JSON.parse(raw) as Asked;
      asked.push(b);
      res.setHeader("content-type", "application/json");
      setTimeout(() => res.end(JSON.stringify({ choices: [{ message: answer(b) }] })), 300);
    });
  }).listen(3197);
});
test.afterAll(() => void server.close());

const SITE = `Clear View window cleaning. Bungalows start at $180, inside and out. We work in Charlottetown, Stratford and Cornwall.
If a window streaks we come back within 7 days and do it again for free. Family run since 2019. Call us for a quote any time.`;

test("an owner trains the AI, and it's used in the projection and by Ask Squall", async ({ page }) => {
  test.setTimeout(240_000);
  const org = await signUpAgency(page, { name: "Tess Trainer", email: "tess@ai.test", password: "ai-pass-1234567" }, "Clear View");
  await db`update organizations set industries = '{exterior_cleaning}' where id = ${org}`;
  await db`insert into customers (organization_id, display_name, first_name, last_name, phone, phone_normalized) values (${org}, 'Dana Reid', 'Dana', 'Reid', '(902) 555-0147', '9025550147')`;

  // Without a key there's nothing of it anywhere.
  await page.goto("/settings");
  await expect(page.getByRole("link", { name: "Company", exact: true })).toBeVisible();
  await expect(page.getByRole("link", { name: "Train your AI" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Ask Squall" })).toHaveCount(0);
  await page.goto("/settings/ai");
  await expect(page.getByText("See the answer")).toHaveCount(0);

  await page.goto("/settings/platform");
  await page.getByRole("button", { name: "Connect free AI" }).click();
  await page.getByLabel("Account ID").fill("a".repeat(32));
  await page.getByLabel("API token").fill("tok_" + "x".repeat(36));
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("button", { name: "Change the key" })).toBeVisible();

  await page.goto("/settings/ai");
  await expect(page.getByText("0 of 12 answered")).toBeVisible();
  await shot(page, "ai-training-empty");
  await page.getByLabel(/Which jobs do you take/).fill("Windows and gutters. No roofs.");
  await page.getByRole("button", { name: "Save answer" }).click();
  await expect(page.getByText("1 of 12 answered")).toBeVisible();
  await expect(page.getByLabel(/Where do you work/)).toBeVisible();
  await page.getByRole("button", { name: "Skip for now" }).click();
  await expect(page.getByLabel(/How do you price/)).toBeVisible();

  await page.getByRole("button", { name: "Paste the words instead" }).click();
  await page.getByLabel("Words from your website").fill(SITE);
  await page.getByRole("button", { name: "Read these words" }).click();
  await expect(page.getByText("3 facts found")).toBeVisible();
  await expect(page.getByText("14 awards")).toHaveCount(0);
  await page.getByRole("checkbox", { name: /come back within 7 days/ }).uncheck();
  await shot(page, "ai-training-facts");
  await page.getByRole("button", { name: "Keep 2 facts" }).click();
  await expect(page.getByText("2 facts saved")).toBeVisible();

  await page.getByLabel("A rule or price").fill("Gutters are $4 a foot, $150 at least");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("button", { name: "Edit: Gutters are $4 a foot, $150 at least" })).toBeVisible();
  await page.getByLabel("A customer's question").fill("How much for a bungalow?");
  await page.getByRole("button", { name: "See the answer" }).click();
  await expect(page.getByText("A bungalow starts at $180")).toBeVisible();
  await expect(page.getByText("Not right? Add the missing fact")).toBeVisible();
  await shot(page, "ai-training");

  await page.goto("/dashboard");
  await page.getByRole("tab", { name: /Next 12 months/ }).click();
  await page.getByRole("button", { name: "With what you told the AI" }).click();
  await expect(page.getByText("Tell it about your year first")).toBeVisible();
  await db`insert into ai_notes (organization_id, kind, key, question, body) values (${org}, 'answer', 'normal_month', 'q', 'About 25 jobs a month, $320 each'), (${org}, 'answer', 'next_year', 'q', 'Closed January and February. Hiring a second tech in spring, 3 houses a day.')`;
  await page.reload();
  await page.getByRole("tab", { name: /Next 12 months/ }).click();
  await page.getByRole("button", { name: "With what you told the AI" }).click();
  await page.getByRole("button", { name: "Work it out", exact: true }).click();
  await expect(page.getByText("June and July carry your year")).toBeVisible();
  await expect(page.getByText("Built on the normal month you described")).toBeVisible();
  await shot(page, "ai-projection");
  await page.getByRole("button", { name: "Add to my plan" }).click();
  await expect(page.getByText("Added to your plan")).toBeVisible();
  await expect(page.getByRole("button", { name: "Add to my plan" })).toHaveCount(0);

  // The home page says what it can do, and a question asked there opens the panel with the answer.
  await expect(page.getByRole("link", { name: "Train your AI, 3 of 12 answered" })).toBeVisible();
  await page.getByRole("button", { name: "Ask Squall" }).click();
  await expect(page.getByRole("button", { name: "Who owes me money?" })).toBeVisible();
  await shot(page, "ask-empty");
  await page.keyboard.press("Escape");
  await page.getByLabel("Ask Squall a question").fill("What's on today?");
  await page.keyboard.press("Enter");
  await expect(page.getByText("You have nothing booked today.")).toHaveCount(1);
  await page.getByLabel("Your question").fill("Text Dana that Thursday morning works");
  await page.keyboard.press("Enter");
  const card = page.getByRole("region", { name: "Text Dana Reid" });
  await expect(card).toContainText("We can fit you in Thursday morning");
  await shot(page, "ask-card");
  expect(await db`select 1 from messages where organization_id = ${org}`).toHaveLength(0);
  await card.getByRole("button", { name: "Send text" }).click();
  // No number is connected in this test, so it says so instead of claiming it went out.
  await expect(card).toContainText(/isn't connected|No business number/);
  await shot(page, "ask-failed");
  await page.reload();
  await page.getByRole("button", { name: "Ask Squall" }).click();
  await expect(page.getByRole("region", { name: "Text Dana Reid" })).toContainText(/isn't connected|No business number/);
  await page.getByRole("button", { name: "New chat" }).click();
  await expect(page.getByRole("button", { name: "Who owes me money?" })).toBeVisible();
});
