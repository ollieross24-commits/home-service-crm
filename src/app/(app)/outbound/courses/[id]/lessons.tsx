"use client";
import { ArrowDown, ArrowUp, MoreHorizontal, Plus, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { MAX_QUESTIONS, lessonProblem, lessonsOf, newLesson, newQuestion, newSection, type Lesson, type Question, type Section } from "@/lib/courses";
import { videoEmbed } from "@/lib/landing-pages";
import { cn } from "@/lib/utils";
import { Picture } from "../../pages/pictures/picture";

/** Moves a lesson one place. At the edge of its section it goes on into the next one. */
function moveLesson(sections: Section[], si: number, li: number, by: -1 | 1): Section[] {
  const next = sections.map((s) => ({ ...s, lessons: [...s.lessons] }));
  const [l] = next[si].lessons.splice(li, 1);
  const to = li + by;
  if (to >= 0 && to <= next[si].lessons.length) next[si].lessons.splice(to, 0, l);
  else if (by < 0) next[si - 1].lessons.push(l);
  else next[si + 1].lessons.unshift(l);
  return next;
}

export function LessonsEditor({ sections, onChange, open, setOpen, done, readOnly }: { sections: Section[]; onChange: (s: Section[]) => void; open: string | null; setOpen: (id: string | null) => void; done: Record<string, number>; readOnly: boolean }) {
  const setSection = (si: number, s: Section) => onChange(sections.map((x, i) => (i === si ? s : x)));
  const setLesson = (si: number, l: Lesson) => setSection(si, { ...sections[si], lessons: sections[si].lessons.map((x) => (x.id === l.id ? l : x)) });
  const add = (si: number) => {
    const l = newLesson();
    setSection(si, { ...sections[si], lessons: [...sections[si].lessons, l] });
    setOpen(l.id);
  };
  const swap = (si: number, by: number) => {
    const next = [...sections];
    [next[si], next[si + by]] = [next[si + by], next[si]];
    onChange(next);
  };
  const all = lessonsOf(sections);
  return (
    <div className="space-y-6">
      {sections.map((s, si) => (
        <section key={s.id} aria-label={s.title || `Section ${si + 1}`}>
          <div className="mb-2 flex items-center gap-1">
            <Input aria-label={`Name of section ${si + 1}`} value={s.title} disabled={readOnly} onChange={(e) => setSection(si, { ...s, title: e.target.value })} maxLength={120} placeholder={sections.length > 1 ? "Name this section" : "Section name, if you want one"} className="h-9 border-transparent bg-transparent px-2 text-[14.5px] font-semibold hover:border-border focus:border-border-strong" />
            {!readOnly && (
              <Dropdown>
                <DropdownTrigger asChild>
                  <Button variant="ghost" size="icon-sm" aria-label={`Change section ${si + 1}`}>
                    <MoreHorizontal />
                  </Button>
                </DropdownTrigger>
                <DropdownContent>
                  <DropdownItem disabled={si === 0} onSelect={() => swap(si, -1)}>
                    <ArrowUp /> Move up
                  </DropdownItem>
                  <DropdownItem disabled={si === sections.length - 1} onSelect={() => swap(si, 1)}>
                    <ArrowDown /> Move down
                  </DropdownItem>
                  <DropdownItem disabled={sections.length === 1} onSelect={() => onChange(sections.filter((_, i) => i !== si))}>
                    <Trash2 /> Delete it{s.lessons.length ? ` and its ${s.lessons.length === 1 ? "lesson" : `${s.lessons.length} lessons`}` : ""}
                  </DropdownItem>
                </DropdownContent>
              </Dropdown>
            )}
          </div>
          <ol className="space-y-2">
            {s.lessons.map((l, li) => {
              const n = all.indexOf(l) + 1;
              const here = open === l.id;
              const bad = lessonProblem(l);
              const note = [l.minutes && `${l.minutes} min`, l.quiz.length && "Quiz", l.afterDays && `Opens on day ${l.afterDays + 1}`, l.preview && "Anyone can read it", done[l.id] && `${done[l.id]} done`].filter(Boolean).join(", ");
              return (
                <li key={l.id} className={cn("rounded-md border", here ? "border-border-strong" : "border-border")}>
                  <div className="flex items-center gap-1 pr-1.5">
                    <button type="button" aria-expanded={here} onClick={() => setOpen(here ? null : l.id)} className="flex min-w-0 flex-1 gap-3 rounded-md px-3 py-2.5 text-left hover:bg-surface-2/60">
                      <span className="w-5 shrink-0 text-right text-[13.5px] tabular-nums text-muted-foreground">{n}</span>
                      <span className="min-w-0">
                        <span className="block truncate text-[13.5px] font-medium">{l.title || "New lesson"}</span>
                        {!here && (bad || note) && <span className={cn("block truncate text-[12.5px]", bad ? "text-foreground" : "text-muted-foreground")}>{bad ? (l.title ? "Not finished" : "Needs a name") : note}</span>}
                      </span>
                    </button>
                    {!readOnly && (
                      <Dropdown>
                        <DropdownTrigger asChild>
                          <Button variant="ghost" size="icon-sm" aria-label={`Change lesson ${n}, ${l.title || "new lesson"}`}>
                            <MoreHorizontal />
                          </Button>
                        </DropdownTrigger>
                        <DropdownContent>
                          <DropdownItem disabled={si === 0 && li === 0} onSelect={() => onChange(moveLesson(sections, si, li, -1))}>
                            <ArrowUp /> Move up
                          </DropdownItem>
                          <DropdownItem disabled={si === sections.length - 1 && li === s.lessons.length - 1} onSelect={() => onChange(moveLesson(sections, si, li, 1))}>
                            <ArrowDown /> Move down
                          </DropdownItem>
                          <DropdownItem onSelect={() => setSection(si, { ...s, lessons: s.lessons.filter((x) => x.id !== l.id) })}>
                            <Trash2 /> Delete
                          </DropdownItem>
                        </DropdownContent>
                      </Dropdown>
                    )}
                  </div>
                  {here && (
                    <fieldset disabled={readOnly} className="min-w-0 space-y-4 border-t border-border px-3 py-4">
                      <LessonFields l={l} set={(x) => setLesson(si, x)} />
                    </fieldset>
                  )}
                </li>
              );
            })}
          </ol>
          {!readOnly && (
            <Button type="button" size="sm" variant="ghost" className="mt-2" onClick={() => add(si)}>
              <Plus /> Add a lesson
            </Button>
          )}
        </section>
      ))}
      {!readOnly && (
        <Button type="button" size="sm" variant="secondary" onClick={() => onChange([...sections, newSection("", [])])}>
          <Plus /> Add a section
        </Button>
      )}
    </div>
  );
}

function LessonFields({ l, set }: { l: Lesson; set: (l: Lesson) => void }) {
  const id = `ls-${l.id}`;
  const num = (v: string, max: number) => Math.min(max, Number(v.replace(/\D/g, "").slice(0, 4)));
  return (
    <>
      <Field label="Name" htmlFor={`${id}-t`}>
        <Input id={`${id}-t`} value={l.title} onChange={(e) => set({ ...l, title: e.target.value })} maxLength={120} placeholder="Add your business details" />
      </Field>
      <Field label="Video" htmlFor={`${id}-v`} hint="A YouTube or Vimeo link. Unlisted YouTube videos work too." error={l.video && !videoEmbed(l.video) ? ["That isn't a YouTube or Vimeo link"] : undefined}>
        <Input id={`${id}-v`} value={l.video} onChange={(e) => set({ ...l, video: e.target.value })} maxLength={500} placeholder="https://youtu.be/" />
      </Field>
      <Field label="Text" htmlFor={`${id}-b`} hint="Start a line with # for a heading or - for a list. Put **two stars** around bold words.">
        <Textarea id={`${id}-b`} rows={9} value={l.body} onChange={(e) => set({ ...l, body: e.target.value })} maxLength={20_000} />
      </Field>
      <Picture value={l.image} onChange={(image) => set({ ...l, image })} />
      <Links l={l} set={set} />
      <Quiz l={l} set={set} />
      <div className="grid grid-cols-2 gap-3">
        <Field label="Minutes it takes" htmlFor={`${id}-m`}>
          <Input id={`${id}-m`} inputMode="numeric" value={l.minutes ?? ""} onChange={(e) => set({ ...l, minutes: num(e.target.value, 600) || null })} />
        </Field>
        <Field label="Opens after days" htmlFor={`${id}-d`} hint={l.afterDays ? undefined : "0 is right away"}>
          <Input id={`${id}-d`} inputMode="numeric" value={l.afterDays} onChange={(e) => set({ ...l, afterDays: num(e.target.value, 365) })} />
        </Field>
      </div>
      <label className="flex items-start justify-between gap-4">
        <span>
          <span className="block text-[13.5px] font-medium">Let anyone read it</span>
          <span className="block text-[12.5px] text-muted-foreground">People can open this lesson on the course&apos;s page before they join.</span>
        </span>
        <Switch checked={l.preview} onCheckedChange={(preview) => set({ ...l, preview })} aria-label="Let anyone read it" />
      </label>
    </>
  );
}

function Links({ l, set }: { l: Lesson; set: (l: Lesson) => void }) {
  const put = (i: number, v: Partial<Lesson["links"][number]>) => set({ ...l, links: l.links.map((x, j) => (j === i ? { ...x, ...v } : x)) });
  return (
    <div>
      <p className="text-[13px] font-medium">Files and links</p>
      {l.links.length > 0 && (
        <ul className="mt-2 space-y-2">
          {l.links.map((x, i) => (
            <li key={i} className="flex items-start gap-1.5">
              <div className="grid min-w-0 flex-1 gap-1.5 sm:grid-cols-[1fr_1.4fr]">
                <Input aria-label={`Name of link ${i + 1}`} value={x.label} onChange={(e) => put(i, { label: e.target.value })} maxLength={80} placeholder="Checklist" />
                <Input aria-label={`Address of link ${i + 1}`} value={x.url} onChange={(e) => put(i, { url: e.target.value })} maxLength={500} placeholder="https://" />
              </div>
              <Button type="button" variant="ghost" size="icon" aria-label={`Remove link ${i + 1}`} onClick={() => set({ ...l, links: l.links.filter((_, j) => j !== i) })}>
                <X />
              </Button>
            </li>
          ))}
        </ul>
      )}
      {l.links.length < 10 && (
        <Button type="button" size="sm" variant="ghost" className="mt-1.5" onClick={() => set({ ...l, links: [...l.links, { label: "", url: "" }] })}>
          <Plus /> Add a link
        </Button>
      )}
    </div>
  );
}

function Quiz({ l, set }: { l: Lesson; set: (l: Lesson) => void }) {
  const put = (q: Question) => set({ ...l, quiz: l.quiz.map((x) => (x.id === q.id ? q : x)) });
  return (
    <div>
      <p className="text-[13px] font-medium">Quiz</p>
      {l.quiz.length === 0 && <p className="mt-0.5 text-[12.5px] text-muted-foreground">Without one, people mark the lesson done themselves.</p>}
      {l.quiz.length > 0 && (
        <ol className="mt-2 space-y-3">
          {l.quiz.map((q, n) => (
            <li key={q.id} className="space-y-2.5 rounded-md bg-surface-2 p-3">
              <div className="flex items-start gap-1.5">
                <Input aria-label={`Question ${n + 1}`} value={q.q} onChange={(e) => put({ ...q, q: e.target.value })} maxLength={300} placeholder="What do you want to check?" className="bg-surface" />
                <Button type="button" variant="ghost" size="icon" aria-label={`Remove question ${n + 1}`} onClick={() => set({ ...l, quiz: l.quiz.filter((x) => x.id !== q.id) })}>
                  <X />
                </Button>
              </div>
              <fieldset className="space-y-1.5">
                <legend className="mb-1 text-[12.5px] text-muted-foreground">Mark the right answer</legend>
                {q.options.map((o, i) => (
                  <div key={i} className="flex items-center gap-2">
                    <input type="radio" name={`right-${q.id}`} checked={q.correct === i} onChange={() => put({ ...q, correct: i })} aria-label={`Answer ${i + 1} is right`} className="size-4 shrink-0 accent-[var(--primary)]" />
                    <Input aria-label={`Question ${n + 1}, answer ${i + 1}`} value={o} onChange={(e) => put({ ...q, options: q.options.map((x, j) => (j === i ? e.target.value : x)) })} maxLength={200} className="bg-surface" />
                    {q.options.length > 2 && (
                      <Button type="button" variant="ghost" size="icon-sm" aria-label={`Remove answer ${i + 1}`} onClick={() => put({ ...q, options: q.options.filter((_, j) => j !== i), correct: q.correct === i ? 0 : q.correct > i ? q.correct - 1 : q.correct })}>
                        <X />
                      </Button>
                    )}
                  </div>
                ))}
                {q.options.length < 6 && (
                  <Button type="button" size="sm" variant="ghost" onClick={() => put({ ...q, options: [...q.options, ""] })}>
                    <Plus /> Add an answer
                  </Button>
                )}
              </fieldset>
              <Input aria-label={`Why that's the answer to question ${n + 1}`} value={q.why} onChange={(e) => put({ ...q, why: e.target.value })} maxLength={500} placeholder="Why it's right, shown once they pass" className="bg-surface" />
            </li>
          ))}
        </ol>
      )}
      {l.quiz.length < MAX_QUESTIONS && (
        <Button type="button" size="sm" variant="ghost" className="mt-1.5" onClick={() => set({ ...l, quiz: [...l.quiz, newQuestion()] })}>
          <Plus /> Add a question
        </Button>
      )}
    </div>
  );
}
