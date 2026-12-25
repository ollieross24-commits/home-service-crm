import { describe, expect, it } from "vitest";
import { problemFrom } from "@/lib/email-problems";

const bounce = (type: string, subType = "General") => problemFrom({ type: "email.bounced", data: { bounce: { type, subType, message: "x" } } });

describe("reading what Resend says", () => {
  it("only gives up on an address when it really doesn't work", () => {
    expect(bounce("Permanent")?.kind).toBe("bounced");
    expect(bounce("Permanent", "Suppressed")?.kind).toBe("bounced");
    expect(bounce("Transient", "MailboxFull")).toEqual({ kind: "later", reason: "Their mailbox is full." });
    expect(bounce("Transient", "Something new")?.kind).toBe("later");
    expect(bounce("Undetermined")?.kind).toBe("later");
    expect(problemFrom({ type: "email.bounced" })?.kind).toBe("later");
    expect(problemFrom({ type: "email.suppressed", data: {} })?.kind).toBe("bounced");
    expect(problemFrom({ type: "email.complained", data: {} })?.kind).toBe("spam");
    expect(problemFrom({ type: "email.delivered", data: {} })).toBeNull();
  });
});
