import { describe, expect, it } from "vitest";
import { TEMPLATES, answerProblem, askedFields, blockInput, contrast, formInput, newBlock, newField, newResult, pageProblem, pageTokens, pointsRange, readableOn, resultFor, resultInput, resultRange, shownPoints, startForm, stepsOf, videoEmbed, type Block, type PageField, type PageForm } from "@/lib/landing-pages";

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

describe("quiz results", () => {
  const pick = (id: string, points: number[], over: object = {}) => ({ ...newField("choice", id), label: id, options: points.map((_, i) => `o${i}`), points, required: true, ...over });
  const results = [newResult("aaaa", { title: "Low" }), newResult("bbbb", { from: 10, title: "Middle" }), newResult("cccc", { from: 20, title: "High" })];
  const quiz = (o: Partial<PageForm> = {}) => ({ kind: "form" as const, blocks: [], form: startForm("x", { fields: [pick("size1", [0, 10]), pick("when1", [0, 15]), newField("email", "mail1")], after: "result", results, ...o }) });

  it("go by the points, and everybody gets one", () => {
    expect([-50, 0, 9, 10, 19, 20, 999].map((n) => resultFor(results, n)?.title)).toEqual(["Low", "Low", "Low", "Middle", "Middle", "High", "High"]);
    expect(resultFor([], 5)).toBeNull();
    expect(results.map((_, i) => resultRange(results, i))).toEqual(["Less than 10 points", "10 to 19 points", "20 points or more"]);
    expect(resultRange([results[0], newResult("dddd", { from: 1 }), newResult("eeee", { from: 2 })], 1)).toBe("1 point");
  });

  it("show the points against what this person could have got", () => {
    const fields = [pick("size1", [-5, 10]), pick("when1", [0, 15], { showIf: { id: "size1", is: ["o1"] } })];
    expect(shownPoints(fields, { size1: "o0" })).toEqual({ got: 0, most: 10 });
    expect(shownPoints(fields, { size1: "o1", when1: "o1" })).toEqual({ got: 25, most: 25 });
    expect(shownPoints([newField("email", "mail1")], {})).toBeNull();
  });

  it("have to be reachable, named and in order before the page goes live", () => {
    expect(pageProblem(quiz())).toBeNull();
    expect(pageProblem(quiz({ results: [results[0]] }))).toMatch(/at least two/);
    expect(pageProblem(quiz({ fields: [newField("email", "mail1")] }))).toMatch(/Give some answers points/);
    expect(pageProblem(quiz({ results: [results[0], { ...results[1], title: "" }] }))).toBe("Result 2 needs a title");
    expect(pageProblem(quiz({ results: [results[0], results[2], results[1]] }))).toMatch(/"Middle" has to start at more points than "High"/);
    expect(pageProblem(quiz({ results: [results[0], { ...results[1], from: 26 }] }))).toMatch(/Nobody can get "Middle"/);
    expect(pageProblem(quiz({ results: [results[0], { ...results[1], from: 0 }] }))).toMatch(/Nobody can get "Low"/);
    expect(pageProblem(quiz({ results: [results[0], { ...results[1], to: "book" }] }))).toMatch(/what the button says/);
    expect(pageProblem(quiz({ results: [results[0], { ...results[1], to: "url", button: "Go" }] }))).toMatch(/add the address/);
    expect(pageProblem(quiz({ results: [{ ...results[0], body: "{{saved.gone}}" }, results[1]] }), [])).toMatch(/no saved detail called gone/);
    // Left over from before another ending was chosen.
    expect(pageProblem(quiz({ after: "thanks", results: [] }))).toBeNull();
  });

  it("only take safe addresses", () => {
    expect(resultInput.safeParse({ ...results[0], to: "url", url: "javascript:alert(1)" }).success).toBe(false);
    expect(resultInput.safeParse({ ...results[0], to: "url", url: "https://a.test/x" }).success).toBe(true);
  });

  it("come ready in the quiz template", () => {
    const t = TEMPLATES.find((x) => x.key === "quiz")!.make("Acme");
    expect(pageProblem({ kind: "page", ...t }, [])).toBeNull();
    expect(formInput.safeParse(t.form).success).toBe(true);
    expect(pointsRange(t.form.fields)).toEqual([0, 100]);
  });
});
