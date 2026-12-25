import { describe, expect, it } from "vitest";
import { emailPage } from "@/lib/outbound-email";
import { brokenButton, buttonText, emailBodyHtml, linksIn, plainWords } from "@/lib/outbound-messages";

const same = (u: string) => u;

describe("buttons in emails", () => {
  it("a named link on its own line is a button, inside a sentence it's a link", () => {
    const html = emailBodyHtml("Hi\n[Book a call](https://a.test/b)\nor read [our prices](https://a.test/p).", (u) => `${u}?t`, { fill: "#112233", ink: "#ffffff" });
    expect(html).toBe(
      '<p style="margin:0 0 14px">Hi</p><table role="presentation" cellpadding="0" cellspacing="0" style="margin:4px 0 18px"><tr><td bgcolor="#112233" style="border-radius:8px;background:#112233"><a href="https://a.test/b?t" style="display:inline-block;padding:12px 22px;color:#ffffff;font-weight:600;text-decoration:none">Book a call</a></td></tr></table><p style="margin:0 0 14px">or read <a href="https://a.test/p?t">our prices</a>.</p>',
    );
  });
  it("only web addresses become links, and markup stays text", () => {
    for (const bad of ["[x](javascript:alert(1))", "[x](data:text/html,1)", "[x](//a.test)", "[x](https://)"]) expect(emailBodyHtml(bad, same)).not.toContain("<a ");
    const html = emailBodyHtml('[<b>"hi"</b>](https://a.test/?a=1&b=2)', same);
    expect(html).not.toContain("<b>");
    expect(html).toContain("&lt;b&gt;&quot;hi&quot;&lt;/b&gt;</a>");
    expect(html).toContain('href="https://a.test/?a=1&amp;b=2"');
  });
  it("counts the same links it shows", () => {
    expect(linksIn("[a](https://a.test/1)[b](https://a.test/2) https://a.test/1, (https://a.test/3).")).toEqual(["https://a.test/1", "https://a.test/2", "https://a.test/3"]);
  });
  it("reads as words where a button can't show", () => {
    expect(plainWords("Hi\n[Book a call]({{book.intro}})\n[See](https://a.test/x) [note](not this)")).toBe("Hi\nBook a call: {{book.intro}}\nSee: https://a.test/x [note](not this)");
  });
  it("names the button that leads nowhere", () => {
    expect(brokenButton("[Go]({{book.intro}}) [Go](https://a.test) [Go]({{ website_report }})")).toBeNull();
    expect(brokenButton("[Fine](https://a.test) [Book](a.test/x)")).toBe("Book");
    expect(brokenButton("[Book]({{first_name}})")).toBe("Book");
  });
  it("what the composer writes always reads back as one button", () => {
    const text = buttonText(" Book [a]\ncall ", "https://en.test/wiki/A_(b)");
    expect(text).toBe("[Book a call](https://en.test/wiki/A_%28b%29)");
    expect(brokenButton(text)).toBeNull();
    expect(emailBodyHtml(text, same)).toContain('href="https://en.test/wiki/A_%28b%29"');
  });
  it("stays quick on long, odd text", () => {
    const t = performance.now();
    for (const s of ["[".repeat(10_000), "[a](".repeat(2500), "[a](https://".repeat(800), "https://".repeat(1200)]) {
      emailBodyHtml(s, same);
      plainWords(s);
      brokenButton(s);
    }
    expect(performance.now() - t).toBeLessThan(500);
  });
});

describe("the look", () => {
  const face = { name: 'Bob & "Sons"', logoUrl: 'https://a.test/logo?x="1"', color: "#ffe100" };
  const page = (o: Partial<Parameters<typeof emailPage>[0]> = {}) => emailPage({ look: "logo", face, body: "[Go](https://a.test)", href: same, foot: "Foot", ...o });
  it("puts the logo on top, or the name without one", () => {
    expect(page()).toContain('src="https://a.test/logo?x=&quot;1&quot;" alt="Bob &amp; &quot;Sons&quot;"');
    expect(page({ face: { ...face, logoUrl: null } })).toContain("<strong style=\"font-size:18px\">Bob &amp; &quot;Sons&quot;</strong>");
    expect(page({ look: "plain" })).not.toContain("Bob");
  });
  it("keeps button words readable on any brand color, and ignores a color that isn't one", () => {
    expect(page()).toContain("background:#ffe100\"><a href=\"https://a.test\" style=\"display:inline-block;padding:12px 22px;color:#000000");
    expect(page({ face: { ...face, color: 'red" onload="x' } })).not.toContain("onload");
  });
});
