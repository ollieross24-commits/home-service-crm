import { describe, expect, it } from "vitest";
import { asTeam, findMentions, matching, noteSaved, typingMention } from "@/lib/mentions";

const team = [
  { userId: "a", name: "Dana Reid" },
  { userId: "b", name: "Dana Reid-Smith" },
  { userId: "c", name: "Tess O'Neil" },
  { userId: "d", name: "José" },
];
const who = (t: string) => findMentions(t, team).flatMap((h) => h.userIds).join();

describe("mentions", () => {
  it("finds who is meant", () => {
    expect(who("@Dana Reid can you call?")).toBe("a");
    expect(who("ask @dana reid-smith, please")).toBe("b");
    expect(who("(@Tess O'Neil)")).toBe("c");
    expect(who("@tess's turn")).toBe("c");
    expect(who("@José, and @Tess")).toBe("d,c");
    // Two Danas: both are asked rather than nobody.
    expect(who("@Dana?")).toBe("a,b");
    expect(findMentions("Hi @Tess O'Neil!", team)[0]).toMatchObject({ start: 3, end: 15 });
  });

  it("leaves everything else alone", () => {
    for (const t of ["info@dana.ca", "@Danae", "@Tessa", "@ Dana", "Dana", "@nobody", "@", "50% @ noon"]) expect(who(t)).toBe("");
    expect(findMentions("@x", [{ userId: "e", name: " " }])).toEqual([]);
  });

  it("knows when somebody is typing one", () => {
    expect(typingMention("ask @da")).toEqual({ from: 4, typed: "da" });
    expect(typingMention("@")).toEqual({ from: 0, typed: "" });
    expect(typingMention("@Dana Re")).toEqual({ from: 0, typed: "Dana Re" });
    expect(typingMention("@Dana Reid call them")).toBeNull();
    expect(typingMention("me@da")).toBeNull();
    expect(typingMention("no")).toBeNull();
    expect(matching("re", team).map((t) => t.userId)).toEqual(["a", "b"]);
    expect(matching("", asTeam(team, "a")).map((t) => t.userId)).toEqual(["b", "c", "d"]);
    expect(noteSaved([])).toBe("Note added");
    expect(noteSaved(["Tess"])).toMatch(/Tess can't open this/);
  });
});
