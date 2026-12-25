import { describe, expect, it } from "vitest";
import { answerSubject, asksToStop, cleanLine, isAutomatic, newWords, sameSubject, senderOf, textFromHtml } from "@/lib/email-reply";

describe("reading an email reply", () => {
  it("keeps only the new words", () => {
    expect(newWords("Sounds good, Tuesday works.\r\n\r\nMoe\r\n\r\nOn Mon, Dec 21, 2026 at 9:14 AM Ollie <hi@agency.test> wrote:\r\n\r\n> Can we talk?\r\n> Ollie\r\n")).toBe("Sounds good, Tuesday works.\n\nMoe");
    expect(newWords("Yes please\n\nOn Mon, Dec 21, 2026 at 9:14 AM Somebody With A Long Name\n<somebody@agency.test> wrote:\nCan we talk?")).toBe("Yes please");
    expect(newWords("Oui merci\n\nLe lun. 21 déc. 2026 à 09:14, Ollie <hi@agency.test> a écrit :\n> Bonjour")).toBe("Oui merci");
    expect(newWords("How much?\n\n________________________________\nFrom: Ollie <hi@agency.test>\nSent: Monday, December 21, 2026 9:14 AM\nTo: Moe\nSubject: Your website\n\nCan we talk?")).toBe("How much?");
    expect(newWords("Sure\n\n-----Original Message-----\nFrom: x")).toBe("Sure");
    expect(newWords("Yes\n> Can we talk?\n> Ollie\n")).toBe("Yes");
  });
  it("keeps answers written between the lines, and never ends up empty", () => {
    const between = "On Mon, Ollie wrote:\n> What's your budget?\nAbout 500\n> When?\nMarch";
    expect(newWords(between)).toBe(between);
    expect(newWords("> only a quote")).toBe("> only a quote");
    expect(newWords("On the roof we saw a leak.\nCall me")).toBe("On the roof we saw a leak.\nCall me");
  });
  it("reads an HTML email as plain text", () => {
    expect(textFromHtml(`<html><head><style>p{color:red}</style><title>x</title></head><body><!-- hi --><div>Tom &amp; Jerry&#39;s <b>caf&eacute;</b><br>5 < 6</div><p>Call me</p><script>alert(1)</script><div class="gmail_quote"><p>old</p></div></body></html>`).trim()).toBe("Tom & Jerry's café\n5 < 6\nCall me");
    expect(textFromHtml("&lt;script&gt;x").trim()).toBe("<script>x");
    expect(newWords(textFromHtml(`<blockquote>all I sent</blockquote>`))).toBe("all I sent");
  });
  it("stays fast on hostile input", () => {
    const t = Date.now();
    for (const x of ["<style", "<b>a", "<!--", "<", "&amp", "<blockquote>", "<br>", "<script></script>", "<p a='"]) textFromHtml(x.repeat(Math.ceil(500_000 / x.length)));
    for (const x of ["On ", "On a wrote:\n", "On a\n", "> a\n", "\n", "From:\n", " ", "_____\n", "On wrote : "]) newWords(x.repeat(Math.ceil(500_000 / x.length)));
    asksToStop("stop ".repeat(100_000));
    sameSubject("re:".repeat(100_000), "re: ".repeat(100_000));
    expect(Date.now() - t).toBeLessThan(4000);
  });
  it("finds who it's really from", () => {
    expect(senderOf('"Lee, Hana" <Hana@X.test>')).toEqual({ email: "hana@x.test", name: "Lee, Hana" });
    expect(senderOf("hana@x.test")).toEqual({ email: "hana@x.test", name: null });
    expect(senderOf('"hana@x.test" <crook@evil.test>')).toEqual({ email: "crook@evil.test", name: null });
    expect(senderOf('"<hana@x.test>" <crook@evil.test>').email).toBe("crook@evil.test");
    expect(senderOf("crook@evil.test (hana@x.test)").email).toBe("");
    expect(senderOf("a@x.test, b@x.test").email).toBe("");
    expect(senderOf("<".repeat(100_000)).email).toBe("");
  });
  it("tells machines from people", () => {
    expect(isAutomatic({ "Auto-Submitted": "auto-replied" }, "moe@x.test", "Re: Hi")).toBe(true);
    expect(isAutomatic({ "auto-submitted": "no" }, "moe@x.test", "Re: Hi")).toBe(false);
    expect(isAutomatic({}, "moe@x.test", "Automatic reply: Hi")).toBe(true);
    expect(isAutomatic({}, "mailer-daemon@x.test", "Re: Hi")).toBe(true);
    expect(isAutomatic({ precedence: "list" }, "moe@x.test", "Re: Out of office space?")).toBe(false);
  });
  it("only takes a clear stop as a stop", () => {
    for (const s of ["STOP", "Unsubscribe.", "Please remove me from your list", "Take me off this mailing list, please!", "Don’t email me\n\nMoe Haddad\nHarbour Roofing", "désabonner"]) expect(asksToStop(s), s).toBe(true);
    for (const s of ["Stop by on Tuesday", "Can you stop the leak?", "remove me and my partner's name from the quote", "", "No thanks"]) expect(asksToStop(s), s).toBe(false);
  });
  it("matches subjects and answers them", () => {
    expect(sameSubject("RE: Fwd: Your website", "your website")).toBe(true);
    expect(sameSubject("", "Re: ")).toBe(false);
    expect(answerSubject("Your {{website}}")).toBe("Re: Your website");
    expect(answerSubject("RE: Your website")).toBe("RE: Your website");
    expect(answerSubject(null)).toBe("Re: your email");
    expect(cleanLine("a\u0000b\n\u202ec  d", 20)).toBe("ab c d");
  });
});
