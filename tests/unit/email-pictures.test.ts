import { describe, expect, it } from "vitest";
import { changePicture, emailPictureText, emailPictures, shownWidth } from "@/lib/email-pictures";
import { brokenButton, brokenLink, emailBodyHtml, linksIn, plainWords } from "@/lib/outbound-messages";

const A = "0b7c1f0a-1111-4222-8333-444455556666";
const B = "0b7c1f0a-1111-4222-8333-444455557777";
const copies = new Map([[A, { src: "https://s.test/a?mail=1&x=1", width: 1200, height: 800 }]]);
const html = (body: string, room?: number) => emailBodyHtml(body, (u) => `${u}?t`, undefined, copies, room);

describe("pictures in emails", () => {
  it("what the composer writes always reads back as one picture", () => {
    const text = emailPictureText(A, " Your [new]\nsite ", "https://a.test/x(1)");
    expect(text).toBe(`[![Your new site](picture:${A})](https://a.test/x%281%29)`);
    expect(emailPictures(text)).toEqual([{ raw: text, at: 0, id: A, alt: "Your new site", to: "https://a.test/x%281%29" }]);
    expect(emailPictures(`a ${emailPictureText(B, "", null)} b ${text}`).map((p) => [p.id, p.to])).toEqual([[B, null], [A, "https://a.test/x%281%29"]]);
  });
  it("shows between the words, with no empty lines, and opens its link", () => {
    const out = html(`Hi\n\n![A "van"](picture:${A})\n\nBye`);
    expect(out.match(/<p /g)).toHaveLength(2);
    expect(out).toMatch(/^<p[^>]*>Hi<\/p><div[^>]*><img src="https:\/\/s\.test\/a\?mail=1&amp;x=1" alt="A &quot;van&quot;" width="600"[^>]*><\/div><p[^>]*>Bye<\/p>$/);
    expect(html(`[![x](picture:${A})](https://a.test/b)`)).toMatch(/^<div[^>]*><a href="https:\/\/a\.test\/b\?t"><img [^>]*><\/a><\/div>$/);
  });
  it("leaves out one that has no copy, and never lets another address in", () => {
    expect(html(`Hi ![x](picture:${B})`)).toBe('<p style="margin:0 0 14px">Hi</p>');
    expect(html("![x](https://evil.test/p.png)")).not.toContain("<img");
    expect(html(`[![x](picture:${A})](javascript:alert)`)).not.toContain("<a ");
  });
  it("never grows a small picture, and keeps a tall one under a screenful", () => {
    expect(shownWidth({ width: 300, height: 200 }, 540)).toBe(300);
    expect(shownWidth({ width: 1200, height: 800 }, 540)).toBe(540);
    expect(shownWidth({ width: 900, height: 1600 }, 600)).toBe(360);
  });
  it("counts taps, reads as words, and names a link that leads nowhere", () => {
    const text = `[![Van](picture:${A})](https://a.test/x) ![](picture:${B})`;
    expect(linksIn(text)).toEqual(["https://a.test/x"]);
    expect(plainWords(text)).toBe("[Picture: Van] https://a.test/x [Picture]");
    expect(brokenButton(text)).toBeNull();
    expect(brokenLink(text)).toBeNull();
    expect(brokenLink(`[![Van](picture:${A})]({{book.intro}})`)).toBeNull();
    expect(brokenLink(`[![Van](picture:${A})](a.test)`)).toBe("picture “Van”");
    expect(brokenLink("[Go](a.test)")).toBe("button “Go”");
  });
  it("comes out without leaving a gap", () => {
    const text = `Hi\n\n![Van](picture:${A})\n\nBye`;
    const [p] = emailPictures(text);
    expect(changePicture(text, p, "")).toBe("Hi\n\nBye");
    expect(changePicture(text, p, "X")).toBe("Hi\n\nX\n\nBye");
  });
  it("stays quick on long, odd text", () => {
    const t = performance.now();
    for (const s of ["[![".repeat(3300), `![a](picture:`.repeat(700), "\n".repeat(9999) + "x", `[![x](picture:${A})](`.repeat(170)]) {
      html(s);
      plainWords(s);
      brokenLink(s);
    }
    expect(performance.now() - t).toBeLessThan(500);
  });
});
