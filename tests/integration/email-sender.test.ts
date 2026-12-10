import { afterAll, describe, expect, it } from "vitest";
import { clearPlatform, saveConnection, setPlatform } from "@/server/integrations/credentials";
import { emailSender, emailStatus } from "@/server/integrations/email";
import { createOrgWithOwner } from "../support/factories";

describe("who emails come from", () => {
  afterAll(() => clearPlatform("email"));

  it("customer emails need the business's own domain; account emails still come from Squall", async () => {
    await setPlatform("email", { from: "Squall <hello@squall.test>", at: new Date().toISOString() }, { apiKey: "re_test" });
    const o = await createOrgWithOwner("Domain Co");

    // No domain yet: estimates and invoices aren't sent from Squall's address.
    expect(await emailSender(o.actor.organizationId, "invoice")).toBeNull();
    expect(await emailSender(o.actor.organizationId, "automation.appointment_reminder")).toBeNull();
    expect((await emailStatus(o.actor.organizationId)).connected).toBe(false);
    // Invitations, sign-in and staff alerts still go out.
    expect((await emailSender(o.actor.organizationId, "team.invitation"))?.from).toBe('"Domain Co" <hello@squall.test>');
    expect(await emailSender(o.actor.organizationId, "notification.job_assigned")).not.toBeNull();
    expect((await emailSender(null, "auth.password_reset"))?.from).toBe("Squall <hello@squall.test>");

    // A verified domain sends everything from the business.
    await saveConnection(o.actor.organizationId, "email_domain", { domain: "domainco.test", domainId: "d1", local: "hello", status: "verified" }, null, null);
    expect((await emailSender(o.actor.organizationId, "invoice"))?.from).toBe('"Domain Co" <hello@domainco.test>');
    expect((await emailStatus(o.actor.organizationId)).connected).toBe(true);
  });

  it("without Resend, a Gmail account sends Squall's account emails, never customer emails", async () => {
    await clearPlatform("email");
    process.env.GMAIL_USER = "squall.test@gmail.com";
    process.env.GMAIL_APP_PASSWORD = "abcd efgh ijkl mnop";
    try {
      const o = await createOrgWithOwner("Gmail Co");
      const invite = await emailSender(o.actor.organizationId, "team.invitation");
      expect(invite?.from).toBe('"Gmail Co" <squall.test@gmail.com>');
      expect(invite?.transport).toEqual({ kind: "gmail", user: "squall.test@gmail.com", pass: "abcdefghijklmnop" });
      expect((await emailSender(null, "auth.password_reset"))?.from).toBe("Squall <squall.test@gmail.com>");
      expect(await emailSender(o.actor.organizationId, "invoice")).toBeNull();
      expect((await emailStatus(o.actor.organizationId)).connected).toBe(false);
    } finally {
      delete process.env.GMAIL_USER;
      delete process.env.GMAIL_APP_PASSWORD;
    }
  });

  it("a connected Gmail sends everything for that business, from its own address", async () => {
    await clearPlatform("email");
    const o = await createOrgWithOwner("Inbox Co");
    await saveConnection(o.actor.organizationId, "gmail", { email: "owner@gmail.test", status: "connected" }, { refreshToken: "rt_test" }, null);
    const s = await emailSender(o.actor.organizationId, "invoice");
    expect(s?.from).toBe('"Inbox Co" <owner@gmail.test>');
    expect(s?.transport).toEqual({ kind: "gmail_api", organizationId: o.actor.organizationId, email: "owner@gmail.test", refreshToken: "rt_test" });
    expect((await emailStatus(o.actor.organizationId)).connected).toBe(true);
    // Once Google drops access, nothing goes out until it's reconnected.
    await saveConnection(o.actor.organizationId, "gmail", { email: "owner@gmail.test", status: "reconnect" }, undefined, null);
    expect(await emailSender(o.actor.organizationId, "invoice")).toBeNull();
  });
});
