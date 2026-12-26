import { createServer, type Server } from "node:http";
import { expect, test } from "@playwright/test";
import { db, shot, signIn, signUpAgency } from "./support";

test.use({ actionTimeout: 15_000 });

type Asked = { messages: { role: string; content: string }[] };
const call = (name: string, args: unknown) => ({ content: null, tool_calls: [{ id: "c1", type: "function", function: { name, arguments: JSON.stringify(args) } }] });

/** Stands in for Cloudflare. */
function answer(b: Asked): Record<string, unknown> {
  const last = b.messages.at(-1)!;
  if (!b.messages[0].content.startsWith("You are the main assistant")) return { content: "Hello" };
  if (/all my businesses doing/.test(last.content)) return call("all_businesses", {});
  if (/Harbour Glass charges/.test(last.content)) return call("remember", { business: "Harbour Glass", fact: "Gutters are $4 a foot" });
  if (last.role === "tool") return { content: last.content.includes("card is shown") ? "I can teach Harbour Glass that. Have a look." : "Both had a quiet month so far.\n- Clear View: nothing finished yet\n- Harbour Glass: nothing finished yet" };
  return { content: "Which business do you mean?" };
}
let server: Server;
test.beforeAll(() => {
  server = createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      res.setHeader("content-type", "application/json");
      setTimeout(() => res.end(JSON.stringify({ choices: [{ message: answer(JSON.parse(raw) as Asked) }] })), 200);
    });
  }).listen(3197);
});
test.afterAll(() => void server.close());

const PASS = "ai-pass-1234567";

test("the owner gives an account the AI and takes it away, and the main AI works across businesses", async ({ page }) => {
  test.setTimeout(240_000);
  // Somebody else's account first, without the AI.
  await signUpAgency(page, { name: "Bob Other", email: "bob@ai2.test", password: PASS }, "Bob Gutters");
  await db`delete from platform_staff where user_id = (select id from "user" where email = 'bob@ai2.test')`;
  await page.goto("/outbound");
  await expect(page.getByRole("button", { name: "Ask Squall" })).toHaveCount(0);
  await page.goto("/admin/ai");
  await expect(page.getByText("Give somebody the AI")).toHaveCount(0);
  await page.context().clearCookies();

  // The Squall owner has two service businesses. The second is made by a sign-up that hands it over.
  const second = await signUpAgency(page, { name: "Temp", email: "temp@ai2.test", password: PASS }, "Harbour Glass");
  await page.context().clearCookies();
  const first = await signUpAgency(page, { name: "Mia Main", email: "mia@ai2.test", password: PASS }, "Clear View");
  await db`update memberships set created_at = now() + interval '1 minute', user_id = (select id from "user" where email = 'mia@ai2.test') where organization_id = ${second}`;
  await db`update organizations set industries = '{exterior_cleaning}' where id in (${first}, ${second})`;
  await page.goto("/settings/platform");
  await page.getByRole("button", { name: "Connect free AI" }).click();
  await page.getByLabel("Account ID").fill("a".repeat(32));
  await page.getByLabel("API token").fill("tok_" + "x".repeat(36));
  await page.getByRole("button", { name: "Connect", exact: true }).click();
  await expect(page.getByRole("button", { name: "Change the key" })).toBeVisible();

  await page.goto("/dashboard");
  await page.getByRole("button", { name: "All my businesses" }).click();
  await shot(page, "main-home");
  await page.getByRole("button", { name: "How are all my businesses doing this month?" }).click();
  await expect(page.getByText("Both had a quiet month so far.")).toBeVisible();
  await page.getByLabel("Your question").fill("Harbour Glass charges $4 a foot for gutters");
  await page.keyboard.press("Enter");
  const card = page.getByRole("region", { name: "Remember this" });
  await expect(card).toContainText("Harbour Glass");
  await shot(page, "main-card");
  await card.getByRole("button", { name: "Remember" }).click();
  await expect(card).toContainText("Saved with your rules");
  // The business's own AI has its own conversation.
  await page.getByRole("dialog").getByRole("button", { name: "Clear View" }).click();
  await expect(page.getByRole("button", { name: "Who owes me money?" }).last()).toBeVisible();
  await expect(page.getByText("Both had a quiet month")).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "All my businesses" }).click();
  await page.getByRole("button", { name: "Open in Harbour Glass" }).click();
  await page.waitForURL(/\/settings\/ai$/);
  await expect(page.getByRole("button", { name: "Edit: Gutters are $4 a foot" })).toBeVisible();

  await page.getByRole("link", { name: "Your main AI" }).click();
  await expect(page.getByText("0 of 12 questions answered")).toHaveCount(2);
  await expect(page.getByText("Not trained yet")).toHaveCount(1);
  await page.getByLabel("Something to keep in mind").fill("I do the books on Fridays");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByRole("button", { name: "Delete: I do the books on Fridays" })).toBeVisible();
  await shot(page, "main-page");
  await page.getByRole("button", { name: "Open Clear View and train it" }).click();
  await page.waitForURL(/\/settings\/ai$/);
  await expect(page.getByRole("button", { name: "Edit: Gutters are $4 a foot" })).toHaveCount(0);

  await page.goto("/admin/ai");
  await expect(page.getByText("Only you have the AI")).toBeVisible();
  await page.getByLabel("Their Squall email").fill("bob@ai2.test");
  await page.getByRole("button", { name: "Give the AI" }).click();
  await expect(page.getByText("Owns Bob Gutters")).toBeVisible();
  await shot(page, "admin-ai");
  await page.getByRole("link", { name: /Bob Other/ }).click();
  await expect(page.getByText("Has the AI", { exact: true })).toBeVisible();
  await expect(page.getByText("Gave them the AI")).toBeVisible();
  await shot(page, "admin-person");
  page.once("dialog", (d) => void d.accept());
  await page.getByRole("button", { name: "Take the AI away" }).click();
  await expect(page.getByText("Has the AI", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Give the AI" }).click();
  await expect(page.getByText("Has the AI", { exact: true })).toBeVisible();
  await page.goto("/dashboard");
  await page.context().clearCookies();

  await signIn(page, "bob@ai2.test", PASS);
  await page.goto("/settings/main-ai");
  await expect(page.getByText("Bob Gutters").last()).toBeVisible();
  await expect(page.getByText("Fridays")).toHaveCount(0);
  await expect(page.getByText("Harbour Glass")).toHaveCount(0);
  await db`delete from ai_access where user_id = (select id from "user" where email = 'bob@ai2.test')`;
  await page.goto("/outbound");
  await expect(page.getByRole("button", { name: "Ask Squall" })).toHaveCount(0);
});
