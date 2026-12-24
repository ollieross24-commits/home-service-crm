import { z } from "zod";
import { videoEmbed } from "./landing-pages";
import { newId } from "./outbound-workflows";

/**
 * Courses: lessons an agency writes for its clients and prospects. A course is sections of lessons, kept as one
 * list. Shared by the editor and the pages people learn from, so the same rules decide what's open and what's done.
 */

export type Question = { id: string; q: string; options: string[]; /** Which option is right. Never sent to a learner. */ correct: number; /** Shown once they've passed. */ why: string };
export type LessonLink = { label: string; url: string };
export type Lesson = {
  id: string;
  title: string;
  video: string;
  /** Plain words with a little formatting: "# " heading, "- " bullet, **bold**. */
  body: string;
  /** A picture from outbound_images, or empty. */
  image: string;
  links: LessonLink[];
  minutes: number | null;
  /** Opens this many days after someone joins. */
  afterDays: number;
  /** Anyone can read it before joining. */
  preview: boolean;
  quiz: Question[];
};
export type Section = { id: string; title: string; lessons: Lesson[] };

export const MAX_SECTIONS = 40;
export const MAX_LESSONS = 200;
export const MAX_QUESTIONS = 20;

const id = z.string().regex(/^[a-z0-9]{4,10}$/);
const url = z
  .string()
  .trim()
  .max(500)
  .transform((v) => (v && !/^[a-z][a-z0-9+.-]*:/i.test(v) ? `https://${v}` : v))
  .refine((v) => /^https?:\/\/[^\s]+\.[^\s]+$/i.test(v) && URL.canParse(v), "Enter a web address, like yoursite.com/guide.pdf");
const question: z.ZodType<Question, unknown> = z
  .object({ id, q: z.string().trim().max(300), options: z.array(z.string().trim().max(200)).max(6), correct: z.number().int().min(0).max(5), why: z.string().trim().max(500) });
const lesson: z.ZodType<Lesson, unknown> = z.object({
  id,
  title: z.string().trim().max(120),
  video: z.string().trim().max(500),
  body: z.string().max(20_000),
  image: z.union([z.uuid(), z.literal("")]),
  links: z.array(z.object({ label: z.string().trim().min(1, "Name each link").max(80), url })).max(10, "Use up to 10 links in a lesson"),
  minutes: z.number().int().min(1, "Enter how many minutes it takes").max(600, "Enter how many minutes it takes").nullable(),
  afterDays: z.number().int().min(0).max(365, "Open lessons within a year"),
  preview: z.boolean(),
  quiz: z.array(question).max(MAX_QUESTIONS, `Use up to ${MAX_QUESTIONS} questions in a quiz`),
});
export const sectionsInput = z
  .array(z.object({ id, title: z.string().trim().max(120), lessons: z.array(lesson).max(MAX_LESSONS) }))
  .max(MAX_SECTIONS, `Use up to ${MAX_SECTIONS} sections`)
  .superRefine((s, ctx) => {
    const ls = lessonsOf(s);
    if (ls.length > MAX_LESSONS) ctx.addIssue({ code: "custom", message: `Use up to ${MAX_LESSONS} lessons in a course` });
    if (new Set(ls.map((l) => l.id)).size !== ls.length) ctx.addIssue({ code: "custom", message: "Two lessons have the same id. Delete one and add it again" });
  });

export const lessonsOf = (sections: Section[]): Lesson[] => sections.flatMap((s) => s.lessons);
export const newLesson = (title = ""): Lesson => ({ id: newId(), title, video: "", body: "", image: "", links: [], minutes: null, afterDays: 0, preview: false, quiz: [] });
export const newSection = (title = "", lessons: Lesson[] = []): Section => ({ id: newId(), title, lessons });
export const newQuestion = (): Question => ({ id: newId(), q: "", options: ["", ""], correct: 0, why: "" });

/** What's wrong with one lesson, or null. */
export function lessonProblem(l: Lesson): string | null {
  if (!l.title.trim()) return "Name every lesson";
  if (l.video && !videoEmbed(l.video)) return `"${l.title}" has a video link that isn't from YouTube or Vimeo`;
  if (!l.video && !l.body.trim() && !l.image && !l.links.length && !l.quiz.length) return `"${l.title}" is empty`;
  for (const q of l.quiz) {
    if (!q.q.trim()) return `A question in "${l.title}" has no words`;
    if (q.options.length < 2 || q.options.some((o) => !o.trim())) return `Give every question in "${l.title}" at least two answers, none of them empty`;
    if (q.correct >= q.options.length) return `Mark the right answer to every question in "${l.title}"`;
  }
  return null;
}

/** What still has to be done before people can take it, or null. */
export function courseProblem(c: { title: string; sections: Section[] }): string | null {
  if (!c.title.trim()) return "Name the course";
  const ls = lessonsOf(c.sections);
  if (!ls.length) return "Add a lesson";
  for (const l of ls) {
    const p = lessonProblem(l);
    if (p) return p;
  }
  return null;
}

// ---- What a learner can open ----

export type Lock = { kind: "date"; opensAt: Date } | { kind: "order"; after: string } | null;

/** Why a lesson is closed to someone, or null when it's open. Something they already finished never closes again. */
export function lockOf(sections: Section[], lessonId: string, m: { joinedAt: Date; done: ReadonlySet<string>; inOrder: boolean }, now = new Date()): Lock {
  const ls = lessonsOf(sections);
  const at = ls.findIndex((l) => l.id === lessonId);
  if (at < 0 || m.done.has(lessonId)) return null;
  const opensAt = new Date(m.joinedAt.getTime() + ls[at].afterDays * 86400_000);
  if (ls[at].afterDays > 0 && opensAt > now) return { kind: "date", opensAt };
  const waiting = m.inOrder ? ls.slice(0, at).find((l) => !m.done.has(l.id)) : undefined;
  return waiting ? { kind: "order", after: waiting.title } : null;
}

/** Done lessons that are still in the course. */
export const doneCount = (sections: Section[], done: ReadonlySet<string>) => lessonsOf(sections).filter((l) => done.has(l.id)).length;

/** The next lesson to do: the first open one they haven't finished. */
export const nextLesson = (sections: Section[], m: Parameters<typeof lockOf>[2], now = new Date()): Lesson | null => lessonsOf(sections).find((l) => !m.done.has(l.id) && !lockOf(sections, l.id, m, now)) ?? null;

// ---- Quizzes ----

export type LearnerQuestion = { id: string; q: string; options: string[] };
/** A quiz without its answers. */
export const withoutAnswers = (quiz: Question[]): LearnerQuestion[] => quiz.map(({ id, q, options }) => ({ id, q, options }));

export function gradeQuiz(quiz: Question[], answers: Record<string, unknown>, passPercent: number): { right: string[]; wrong: string[]; percent: number; passed: boolean } {
  const right = quiz.filter((q) => answers[q.id] === q.correct).map((q) => q.id);
  const percent = quiz.length ? Math.round((right.length / quiz.length) * 100) : 100;
  // Compared on the exact share, so rounding never tips someone over the line.
  return { right, wrong: quiz.filter((q) => !right.includes(q.id)).map((q) => q.id), percent, passed: !quiz.length || right.length * 100 >= passPercent * quiz.length };
}

/** "3 lessons, about 25 minutes". */
export function sizeText(sections: { lessons: { minutes: number | null }[] }[]) {
  const ls = sections.flatMap((s) => s.lessons);
  const min = ls.reduce((n, l) => n + (l.minutes ?? 0), 0);
  const long = min >= 90 ? `${Math.round(min / 30) / 2} hours` : `${min} minutes`;
  return `${ls.length} ${ls.length === 1 ? "lesson" : "lessons"}${min ? `, about ${long}` : ""}`;
}

// ---- Ready-made ----

type Start = { title: string; summary: string; sections: Section[] };
const l = (title: string, minutes: number, body: string, quiz: Omit<Question, "id">[] = []): Lesson => ({ ...newLesson(title), minutes, body, quiz: quiz.map((q) => ({ id: newId(), ...q })) });

export const COURSE_STARTS: { key: string; name: string; what: string; forClients: boolean; make: (agency: string) => Start }[] = [
  {
    key: "setup",
    name: "Get a new client set up",
    what: "Walks a new client through their Squall account, from business details to their first review.",
    forClients: true,
    make: (agency) => ({
      title: "Set up your account",
      summary: `Everything to do in your first week with ${agency}. Most of it takes a few minutes.`,
      sections: [
        newSection("Before your first job", [
          l("Add your business details", 5, "Your name, phone number and logo go on every estimate and invoice, so start here.\n\n- Open Settings, then Company\n- Check your phone number and address\n- Add your logo\n- Open Tax and check your rate"),
          l("Bring your customers in", 10, "If you have a list already, there's no need to type it again.\n\n- Open Customers and choose Import\n- Pick your spreadsheet\n- Match the columns, then check the first few rows\n\nNo list? Add customers one at a time as they call."),
          l("Invite your team", 5, "Everyone gets their own login, and you decide what each person can see.\n\n- Open Team and choose Invite\n- Pick a role. Technicians only see their own jobs\n- They get an email with a link to join"),
        ]),
        newSection("Get paid and get found", [
          l("Send your first estimate and invoice", 10, "Customers can accept an estimate and pay an invoice from their phone.\n\n- Make an estimate and send it to yourself first, so you see what your customer sees\n- Accept it, turn it into a job, then send the invoice"),
          l("Ask for reviews", 5, "Reviews are how most new customers choose.\n\n- Open Reviews and add your Google review link\n- Turn on review requests\n- After a finished job, your customer gets asked how it went", [
            { q: "When does a customer get asked for a review?", options: ["As soon as they call", "After a job is finished", "When you send an estimate"], correct: 1, why: "They've just seen the work, so it's the easiest time to say something good about it." },
          ]),
        ]),
      ],
    }),
  },
  {
    key: "leads",
    name: "Free mini course for leads",
    what: "Three short lessons people sign up for, so you get their name and email.",
    forClients: false,
    make: (agency) => ({
      title: "Stop losing calls to the next company on the list",
      summary: `A short course from ${agency} for owners who can't always pick up.`,
      sections: [
        newSection("The three lessons", [
          { ...l("Find out how many calls you miss", 5, "Open the call log on your phone and count last week's missed calls. Then count how many you called back within ten minutes.\n\nWrite both numbers down. You'll use them in the next lesson."), preview: true },
          l("Work out what a missed call costs", 5, "Multiply your missed calls in a month by how many callers usually book, then by your average job.\n\n**An example:** 20 missed calls, 1 in 4 books, $400 a job. That's $2,000 a month."),
          l("Answer without stopping work", 5, "You don't have to pick up. You have to answer.\n\n- Send a text back right away that says when you'll call\n- Set one time each day to return calls\n- Give people a link to book on their own"),
        ]),
      ],
    }),
  },
];
