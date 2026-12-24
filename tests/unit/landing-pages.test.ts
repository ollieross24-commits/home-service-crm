import { describe, expect, it } from "vitest";
import { TEMPLATES, answerProblem, askedFields, blockInput, contrast, formInput, newBlock, newField, pageProblem, pageTokens, readableOn, startForm, stepsOf, videoEmbed, type Block, type PageField } from "@/lib/landing-pages";

describe("videos", () => {
  it("only ever makes a YouTube or Vimeo player", () => {
    expect(videoEmbed("https://www.youtube.com/watch?v=dQw4w9WgXcQ&t=3")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(videoEmbed("https://youtu.be/dQw4w9WgXcQ")).toBe("https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ");
    expect(videoEmbed("https://vimeo.com/123456789")).toBe("https://player.vimeo.com/video/123456789?dnt=1");
    for (const bad of ["javascript:alert(1)", "https://evil.test/watch?v=dQw4w9WgXcQ", "https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ", "https://youtu.be/../x\"onload=", "http://youtu.be/dQw4w9WgXcQ", "nope"]) expect(videoEmbed(bad), bad).toBeNull();
  });
});

describe("links on pages", () => {
  it("refuses anything but https", () => {
    const b = { ...newBlock("button", "abcd1"), label: "Go" };
    for (const url of ["javascript:alert(1)", "http://a.test", "https://a.test/\"x", "data:text/html,x"]) expect(blockInput.safeParse({ ...b, url }).success, url).toBe(false);
    expect(blockInput.safeParse({ ...b, url: "https://a.test/x?y=1" }).success).toBe(true);
    expect(formInput.safeParse(startForm("X", { after: "url", url: "javascript:1" })).success).toBe(false);
  });
});

describe("answers", () => {
  it("checks each kind", () => {
    const q = (kind: Parameters<typeof newField>[0], o = {}) => ({ ...newField(kind, "abcd1"), required: true, label: "Q", ...o });
    expect(answerProblem(q("email"), "nope")).toMatch(/full email/);
    expect(answerProblem(q("email"), "a@b.test")).toBeNull();
    expect(answerProblem(q("phone"), "555")).toMatch(/10-digit/);
    expect(answerProblem(q("text"), "  ")).toMatch(/Enter/);
    expect(answerProblem(q("text", { required: false }), "")).toBeNull();
    expect(answerProblem(q("choice", { options: ["A", "B"] }), "C")).toMatch(/choices/);
    expect(answerProblem(q("checks", { options: ["A", "B"] }), ["A", "C"])).toMatch(/choices/);
    expect(answerProblem(q("checks", { options: ["A", "B"] }), ["A", "B"])).toBeNull();
  });
});

describe("colors stay readable", () => {
  it("on any brand color and look", () => {
    for (const accent of ["#ffffff", "#ffff00", "#0f5e6b", "#000000", "#7fd4ff", "#ff0000"])
      for (const look of ["light", "dark", "color"] as const) {
        const t = pageTokens({ look, type: "plain", accent });
        expect(contrast(t["--page-ink"], t["--background"]), `${accent} ${look} ink`).toBeGreaterThanOrEqual(4.5);
        expect(contrast(t["--primary"], t["--background"]), `${accent} ${look} button`).toBeGreaterThanOrEqual(3);
        expect(contrast(t["--primary-foreground"], t["--primary"]), `${accent} ${look} button words`).toBeGreaterThanOrEqual(4.5);
      }
    expect(readableOn("#0f5e6b", "#ffffff")).toBe("#0f5e6b");
  });
});

describe("before it goes live", () => {
  it("templates are valid, and only the booking one still needs a choice", () => {
    for (const t of TEMPLATES) {
      const p = t.make("Acme");
      for (const b of p.blocks) expect(blockInput.safeParse(b).success, `${t.key} ${b.type}`).toBe(true);
      expect(formInput.safeParse(p.form).success, t.key).toBe(true);
      expect(pageProblem({ kind: t.kind, blocks: p.blocks, form: p.form })).toBe(t.key === "call" ? "Pick a time: choose a booking page" : null);
    }
  });
  it("needs a way to answer people", () => {
    const form = startForm("X", { fields: [newField("name", "abcd1")] });
    expect(pageProblem({ kind: "form", blocks: [], form })).toMatch(/email or phone/);
    const hero = { ...newBlock("hero", "hero1"), heading: "Hi", side: "none" } as Block;
    expect(pageProblem({ kind: "page", blocks: [hero], form })).toBeNull();
  });
});

describe("forms with steps and follow-up questions", () => {
  const q = (id: string, kind: PageField["kind"], over: Partial<PageField> = {}) => ({ ...newField(kind, id), label: id, ...over });
  const yes = (id: string, ...is: string[]) => ({ showIf: { id, is } });
  const mail = q("mail1", "email");
  const ids = (f: PageField[]) => f.map((x) => x.id);
  const fields = [q("ads01", "choice", { options: ["Yes", "No"] }), q("site1", "choice", { options: ["Good", "Bad"], ...yes("ads01", "Yes") }), q("why01", "text", yes("site1", "Bad")), q("pick1", "checks", { options: ["A", "B", "C"], step: true }), q("ab001", "text", yes("pick1", "A", "B")), { ...mail, step: true }];

  it("asks only what fits the answers so far, all the way down", () => {
    expect(ids(askedFields(fields, {}))).toEqual(["ads01", "pick1", "mail1"]);
    expect(ids(askedFields(fields, { ads01: "Yes", site1: "Bad", pick1: ["C", "B"] }))).toEqual(ids(fields));
    // They went back and changed the first answer. What hung on it is gone, and what hung on that too.
    expect(ids(askedFields(fields, { ads01: "No", site1: "Bad", pick1: ["C"] }))).toEqual(["ads01", "pick1", "mail1"]);
    // Spaces around an answer don't let anyone slip past what hangs on it.
    expect(ids(askedFields(fields, { ads01: " Yes " }))).toEqual(ids(askedFields(fields, { ads01: "Yes" })));
    // Tied to a question that no longer exists, or that comes later.
    expect(ids(askedFields([q("lost1", "text", yes("gone1", "x"))], {}))).toEqual(["lost1"]);
    expect(ids(askedFields([q("early", "text", yes("ads01", "Yes")), fields[0]], { ads01: "Yes" }))).toEqual(["ads01"]);
  });

  it("cuts a form into steps", () => {
    expect(stepsOf(fields).map(ids)).toEqual([["ads01", "site1", "why01"], ["pick1", "ab001"], ["mail1"]]);
    expect(stepsOf([{ ...mail, step: true }])).toHaveLength(1);
    expect(stepsOf([])).toEqual([]);
  });

  it("stays offline until every follow-up makes sense and everyone leaves a way to be reached", () => {
    const check = (f: PageField[]) => pageProblem({ kind: "form", blocks: [], form: startForm("X", { fields: f }) });
    expect(check(fields)).toBeNull();
    expect(check([fields[0], { ...mail, ...yes("ads01", "Yes") }])).toMatch(/Ask everyone/);
    expect(check([fields[1], fields[0], mail])).toMatch(/"site1" depends on a question/);
    expect(check([fields[0], q("next1", "text", yes("ads01")), mail])).toMatch(/Choose which answers to "ads01"/);
    expect(check([fields[0], q("next1", "text", yes("ads01", "Maybe")), mail])).toMatch(/Choose which answers/);
  });
});
