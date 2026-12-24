import { describe, expect, it } from "vitest";
import { COURSE_STARTS, courseProblem, gradeQuiz, lessonProblem, lockOf, newLesson, newSection, nextLesson, sectionsInput, sizeText, withoutAnswers, type Lesson } from "@/lib/courses";

const lesson = (id: string, v: Partial<Lesson> = {}): Lesson => ({ ...newLesson(id.toUpperCase()), id, body: "Words", ...v });
const three = [newSection("One", [lesson("aaaa"), lesson("bbbb", { afterDays: 3 })]), newSection("Two", [lesson("cccc")])];
const joinedAt = new Date("2026-12-01T12:00:00Z");
const on = (day: number) => new Date(joinedAt.getTime() + day * 86400_000);
const has = (...ids: string[]) => new Set(ids);

describe("what's open", () => {
  it("opens a dripped lesson on its day, not before", () => {
    const m = { joinedAt, done: has(), inOrder: false };
    expect(lockOf(three, "bbbb", m, on(2.99))).toEqual({ kind: "date", opensAt: on(3) });
    expect(lockOf(three, "bbbb", m, on(3))).toBeNull();
    expect(lockOf(three, "cccc", m, on(0))).toBeNull();
    expect(nextLesson(three, { ...m, done: has("aaaa") }, on(1))?.id).toBe("cccc");
  });
  it("in order: each waits for everything above it, and a finished one stays open", () => {
    const m = { joinedAt, done: has("aaaa"), inOrder: true };
    expect(lockOf(three, "cccc", m, on(9))).toEqual({ kind: "order", after: "BBBB" });
    expect(lockOf(three, "cccc", { ...m, done: has("cccc") }, on(0))).toBeNull();
    expect(nextLesson(three, m, on(1))).toBeNull();
    expect(nextLesson(three, m, on(4))?.id).toBe("bbbb");
  });
});

describe("quizzes", () => {
  const quiz = ["q111", "q222", "q333"].map((id) => ({ id, q: "?", options: ["a", "b"], correct: 1, why: "because" }));
  it("needs the exact share, whatever it rounds to", () => {
    expect(gradeQuiz(quiz, { q111: 1, q222: 1, q333: 0 }, 67)).toMatchObject({ percent: 67, passed: false, wrong: ["q333"] });
    expect(gradeQuiz(quiz, { q111: 1, q222: 1, q333: 0 }, 66)).toMatchObject({ passed: true });
    expect(gradeQuiz(quiz, { q111: "1" }, 1)).toMatchObject({ percent: 0, passed: false });
  });
  it("never carries the answers", () => {
    expect(JSON.stringify(withoutAnswers(quiz))).not.toMatch(/correct|because/);
  });
});

describe("writing one", () => {
  it("says what's missing", () => {
    expect(courseProblem({ title: "X", sections: [] })).toBe("Add a lesson");
    expect(lessonProblem(lesson("aaaa", { body: "" }))).toMatch(/is empty/);
    expect(lessonProblem(lesson("aaaa", { video: "https://evil.test/v" }))).toMatch(/YouTube or Vimeo/);
    expect(lessonProblem(lesson("aaaa", { quiz: [{ id: "q111", q: "A?", options: ["a", "b"], correct: 2, why: "" }] }))).toMatch(/right answer/);
  });
  it("only takes web links, and adds https", () => {
    const with_ = (url: string) => sectionsInput.safeParse([newSection("A", [lesson("aaaa", { links: [{ label: "Guide", url }] })])]);
    expect(with_("javascript:alert(1)").success).toBe(false);
    expect(with_("data:text/html,x").success).toBe(false);
    expect(with_("yoursite.com/a.pdf").data?.[0].lessons[0].links[0].url).toBe("https://yoursite.com/a.pdf");
  });
  it("refuses two lessons with one id", () => {
    expect(sectionsInput.safeParse([newSection("A", [lesson("aaaa"), lesson("aaaa")])]).success).toBe(false);
  });
  it("starts from ready-made courses that are complete", () => {
    for (const s of COURSE_STARTS) {
      const c = s.make("Island Leads");
      expect(courseProblem(c)).toBeNull();
      expect(sectionsInput.safeParse(c.sections).success).toBe(true);
    }
    expect(sizeText(three)).toBe("3 lessons");
  });
});
