import { describe, expect, it } from "vitest";
import { DIRECT, OWN, cleanSource, onPhone, phoneNote, share, sourceOf } from "@/lib/page-numbers";

const from = (query: string, ref: string | null = null, host = "go.agency.test") => sourceOf(new URLSearchParams(query), ref, host);

describe("where a visitor came from", () => {
  it("goes by what the link says first, whichever way it's written", () => {
    expect(["utm_source=fb", "utm_source=Facebook", "utm_source=META&gclid=x"].map((q) => from(q, "https://www.google.com/"))).toEqual(["Facebook", "Facebook", "Facebook"]);
    expect([from("utm_source=flyer"), from("utm_source=QR%20code"), from("utm_source=été")]).toEqual(["Flyer", "QR code", "Été"]);
  });
  it("then by ad clicks and the page before", () => {
    expect(from("gclid=abc")).toBe("Google ads");
    expect(from("msclkid=abc", "https://www.bing.com/")).toBe("Bing ads");
    expect(from("", "https://www.google.ca/")).toBe("Google");
    expect(from("", "https://google.co.uk/search")).toBe("Google");
    expect(from("", "https://mail.google.com/")).toBe("Gmail");
    expect(from("", "android-app://com.google.android.gm/")).toBe("Gmail");
    expect(from("fbclid=abc", "https://l.instagram.com/")).toBe("Instagram");
    expect(from("fbclid=abc")).toBe("Facebook");
    expect(from("", "https://t.co/abc")).toBe("X");
    expect(from("", "https://www.roofers-forum.test/thread/9")).toBe("roofers-forum.test");
  });
  it("isn't fooled by look-alikes, its own address or nonsense", () => {
    expect(from("", "https://notgoogle.com/")).toBe("notgoogle.com");
    expect(from("", "https://facebook.com.evil.test/")).toBe("facebook.com.evil.test");
    expect(from("", "https://go.agency.test/other", "go.agency.test:3000")).toBe(OWN);
    for (const [q, r] of [["", null], ["", "not a url"], ["utm_source=", ""], ["utm_source=<>", null]] as const) expect(from(q, r)).toBe(DIRECT);
  });
  it("keeps only a short run of plain characters", () => {
    expect(cleanSource('<img src=x onerror="alert(1)">\u202e\u0000')).toBe("img src x onerror alert(1)");
    expect(cleanSource("a".repeat(5000)).length).toBe(60);
    for (const bad of [null, 5, {}, ["x"]]) expect(cleanSource(bad)).toBe("");
  });
});

describe("the numbers", () => {
  it("shows a share only when it makes sense", () => {
    expect([share(5, 100), share(42, 100), share(0, 10), share(3, 2), share(0, 0)]).toEqual(["5.0%", "42%", "0%", null, null]);
  });
  it("says phones do worse only with enough visits", () => {
    expect(phoneNote({ visits: 400, filled: 8 }, { visits: 200, filled: 16 })).toMatch(/phone/);
    expect(phoneNote({ visits: 400, filled: 30 }, { visits: 200, filled: 16 })).toBeNull();
    expect(phoneNote({ visits: 40, filled: 0 }, { visits: 200, filled: 16 })).toBeNull();
  });
  it("knows a phone", () => {
    expect(onPhone("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X) Mobile/15E148")).toBe(true);
    expect(onPhone("Mozilla/5.0 (X11; Linux x86_64) Chrome/140 Safari/537.36")).toBe(false);
    expect(onPhone(null)).toBe(false);
  });
});
