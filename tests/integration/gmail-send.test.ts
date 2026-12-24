import { afterEach, describe, expect, it, vi } from "vitest";
import { sendViaGmail } from "@/server/integrations/email/gmail-oauth";

const calls: { url: string; type: string; body: unknown }[] = [];
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  calls.length = 0;
});
function google() {
  vi.stubEnv("GOOGLE_CLIENT_ID", "id");
  vi.stubEnv("GOOGLE_CLIENT_SECRET", "secret");
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    calls.push({ url: String(url), type: new Headers(init.headers).get("content-type") ?? "", body: init.body });
    return Response.json(String(url).includes("/messages/send") ? { id: "m1" } : { access_token: "at" });
  });
}
const mail = { from: "a@b.test", to: "c@d.test", subject: "Hi", html: "<p>Hi</p>", text: "Hi" };

describe("sending through Gmail", () => {
  it("sends a plain email as JSON", async () => {
    google();
    expect(await sendViaGmail("org", "rt", "a@b.test", mail)).toBe("m1");
    const { url, body } = calls.at(-1)!;
    expect(url).toBe("https://gmail.googleapis.com/gmail/v1/users/me/messages/send");
    expect(Buffer.from(JSON.parse(body as string).raw, "base64url").toString()).toContain("Subject: Hi");
  });

  it("uploads one with big files on it, as it is", async () => {
    google();
    await sendViaGmail("org", "rt", "a@b.test", { ...mail, attachments: [{ filename: "prices.pdf", content: Buffer.alloc(2 * 1024 * 1024, 1), contentType: "application/pdf" }] });
    const { url, type, body } = calls.at(-1)!;
    expect(url).toBe("https://gmail.googleapis.com/upload/gmail/v1/users/me/messages/send?uploadType=media");
    expect(type).toBe("message/rfc822");
    expect(Buffer.from(body as Buffer).toString()).toMatch(/filename=prices\.pdf/);
  });
});
