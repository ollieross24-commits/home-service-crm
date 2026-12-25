import { describe, expect, it } from "vitest";
import { captionFor, gapsIn, hookService, lengthOn, namesOf, notesFor, openUrl, STARTERS, stateOf, titleOf, wordsFor } from "@/lib/social";

const post = { body: "Same driveway, same day.", versions: { x: "Clean driveway." } };
const link = "https://squall.test/r/abc1234";

describe("what a post says on each network", () => {
  it("uses a network's own words when it has them", () => {
    expect(wordsFor(post, "x")).toBe("Clean driveway.");
    expect(wordsFor(post, "facebook")).toBe("Same driveway, same day.");
    expect(wordsFor({ body: "A", versions: { x: "  " } }, "x")).toBe("A");
  });
  it("puts the link under the words only where it can be tapped there, and only once", () => {
    expect(captionFor(post, "facebook", link)).toBe(`Same driveway, same day.\n\n${link}`);
    expect(captionFor(post, "instagram", link)).toBe("Same driveway, same day.");
    expect(captionFor(post, "google", link)).toBe("Same driveway, same day.");
    expect(captionFor({ body: `See ${link}`, versions: {} }, "facebook", link)).toBe(`See ${link}`);
    expect(captionFor({ body: "", versions: {} }, "facebook", link)).toBe(link);
  });
  it("counts an X link as 23 and an emoji as one", () => {
    expect(lengthOn("x", `Hi ${link}`)).toBe(26);
    expect(lengthOn("facebook", `Hi ${link}`)).toBe(3 + link.length);
    expect(lengthOn("facebook", "🧽🧽")).toBe(2);
  });
});

describe("what's wrong before it goes up", () => {
  const stops = (...a: Parameters<typeof notesFor>) => notesFor(...a).filter((n) => n.stop).map((n) => n.text);
  it("catches blanks, length, missing pictures and too many hashtags", () => {
    expect(stops("facebook", "Meet [name] and [name]", 0, null)).toEqual(["Fill in [name]."]);
    expect(stops("x", "a".repeat(290), 0, null)[0]).toMatch(/^10 characters too long/);
    expect(stops("instagram", "Hi", 0, null)[0]).toMatch(/needs a picture/);
    expect(stops("instagram", "#a #b #c #d #e #f", 1, null)[0]).toMatch(/5 hashtags. This has 6/);
    expect(stops("facebook", "", 0, null)).toEqual(["Write something or add a picture."]);
    expect(stops("facebook", "Ready", 0, null)).toEqual([]);
  });
  it("warns without stopping", () => {
    expect(notesFor("google", "Call 902-555-0134 today", 0, null)).toEqual([{ stop: false, text: expect.stringContaining("phone number") }]);
    expect(notesFor("google", "24 jobs in 2026", 0, null)).toEqual([]);
    expect(notesFor("instagram", "Hi", 1, link)[0]).toMatchObject({ stop: false, text: expect.stringContaining("bio") });
    expect(notesFor("x", "Hi", 5, null)[0]).toMatchObject({ stop: false });
  });
  it("every ready-made post says what to fill in, and none is too long for X's bigger neighbours", () => {
    for (const s of STARTERS) expect(notesFor("google", s.body.replace(/\[[^\]]+\]/g, "word"), 1, null), s.key).toEqual([]);
    expect(gapsIn(STARTERS[0].body)).toContain("[neighbourhood]");
    expect(new Set(STARTERS.map((s) => s.key)).size).toBe(STARTERS.length);
  });
});

describe("where automatic posts may be sent", () => {
  it("takes Make and Zapier webhooks", () => {
    expect(hookService("https://hook.us1.make.com/abcdefgh12345")).toBe("Make");
    expect(hookService(" https://hook.eu2.make.com/abcdefgh12345 ")).toBe("Make");
    expect(hookService("https://hooks.zapier.com/hooks/catch/123/abc/")).toBe("Zapier");
  });
  it.each([
    "http://hook.us1.make.com/abcdefgh", "https://hook.us1.make.com:8443/abcdefgh", "https://a:b@hook.us1.make.com/abcdefgh", "https://hook.us1.make.com/", "https://evil.com/hook.us1.make.com/abcdefgh",
    "https://hook.us1.make.com.evil.com/abcdefgh", "https://xhook.make.com/abcdefgh", "https://hook.a.b.make.com/abcdefgh", "https://www.make.com/abcdefgh", "https://hooks.zapier.com/other/123456",
    "https://169.254.169.254/latest/meta-data", "https://localhost/abcdefgh", "file:///etc/passwd", "javascript:alert(1)", "", "hook.us1.make.com/abcdefgh",
  ])("refuses %s", (u) => expect(hookService(u)).toBeNull());
});

it("names, states and titles", () => {
  expect(namesOf(["facebook", "instagram", "x"])).toBe("Facebook, Instagram and X");
  expect(namesOf(["x"])).toBe("X");
  const now = new Date("2027-01-05T12:00:00Z");
  expect(stateOf({ scheduledAt: null, doneAt: null }, now)).toBe("idea");
  expect(stateOf({ scheduledAt: "2027-01-06T12:00:00Z", doneAt: null }, now)).toBe("planned");
  expect(stateOf({ scheduledAt: "2027-01-05T12:00:00Z", doneAt: null }, now)).toBe("due");
  expect(stateOf({ scheduledAt: null, doneAt: now }, now)).toBe("posted");
  expect(titleOf({ body: "\nFirst line\nSecond" })).toBe("First line");
  expect(titleOf({ body: "", versions: { x: "Only on X" } })).toBe("Only on X");
  expect(titleOf({ body: "", pictures: ["a"] })).toBe("Picture without words");
  expect(openUrl("x", {}, "a & b")).toBe("https://x.com/intent/post?text=a%20%26%20b");
  expect(openUrl("facebook", { facebook: "https://www.facebook.com/us" }, "a")).toBe("https://www.facebook.com/us");
});
