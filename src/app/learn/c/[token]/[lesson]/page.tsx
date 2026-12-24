import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronDown, MessagesSquare } from "lucide-react";
import { LearnFrame, LearnTitle, Progress } from "@/components/learn/frame";
import { LessonBody } from "@/components/learn/lesson-body";
import { Outline } from "@/components/learn/outline";
import { buttonVariants } from "@/components/ui/button";
import { formatInTz } from "@/lib/dates";
import { learnerLesson } from "@/server/domain/courses/learn";
import { BackToSquall, DoneButton, Quiz, Seen } from "../parts";

type Props = { params: Promise<{ token: string; lesson: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token, lesson } = await params;
  const p = await learnerLesson(token, lesson);
  return { title: { absolute: p ? `${p.lesson.title} | ${p.course.title}` : "Page not found" } };
}

export default async function LessonPage({ params }: Props) {
  const { token, lesson } = await params;
  const p = await learnerLesson(token, lesson);
  if (!p) notFound();
  const base = `/learn/c/${token}`;
  const at = p.sections.flatMap((s) => s.lessons).findIndex((l) => l.id === lesson) + 1;
  const outline = <Outline small sections={p.sections} tz={p.org.timezone} href={(l) => `${base}/${l.id}`} current={lesson} />;
  return (
    <LearnFrame wide org={p.org} aside={p.inApp ? <BackToSquall /> : null}>
      <Seen token={token} />
      <div className="mx-auto grid w-full max-w-[1180px] gap-x-14 px-5 sm:px-8 lg:grid-cols-[17rem_minmax(0,1fr)]">
        <nav aria-label="Lessons" className="max-lg:hidden">
          <div className="sticky top-0 max-h-dvh overflow-y-auto py-12 pr-2">
            <Link href={base} className="text-[15px] font-semibold hover:underline">
              {p.course.title}
            </Link>
            <Progress done={p.done} total={p.total} className="mb-7 mt-3" />
            {outline}
            {p.talk !== null && (
              <Link href={`${base}/talk`} className="mt-7 flex items-center gap-2 border-t border-border pt-5 text-[14px] hover:underline">
                <MessagesSquare className="size-4 text-muted-foreground" aria-hidden /> Discussion
              </Link>
            )}
          </div>
        </nav>
        <main className="min-w-0 pb-16 pt-6 lg:pt-12">
          <details className="group mb-7 border-b border-border pb-4 lg:hidden">
            <summary className="flex min-h-11 cursor-pointer list-none items-center justify-between gap-3 text-[15px] [&::-webkit-details-marker]:hidden">
              <span className="min-w-0 truncate font-medium">{p.course.title}</span>
              <span className="flex shrink-0 items-center gap-1.5 tabular-nums text-muted-foreground">
                Lesson {at} of {p.total} <ChevronDown className="size-4 transition-transform group-open:rotate-180" aria-hidden />
              </span>
            </summary>
            <div className="pb-2 pt-4">
              <Link href={base} className="mb-5 inline-block text-[14.5px] underline underline-offset-4">
                Course overview
              </Link>
              {outline}
            </div>
          </details>
          <LearnTitle className="mb-8 max-w-[24ch]">{p.lesson.title}</LearnTitle>
          {p.lock ? (
            <div className="max-w-[60ch]">
              <p className="text-[17px]">{p.lock.kind === "date" ? `This lesson opens ${formatInTz(p.lock.opensAt, p.org.timezone, "EEEE, MMMM d")}.` : `Finish "${p.lock.after}" first, then this one opens.`}</p>
              <Link href={p.next ? `${base}/${p.next}` : base} className={`${buttonVariants({ size: "lg" })} mt-6`}>
                {p.next ? "Go to your next lesson" : "Back to the course"}
              </Link>
            </div>
          ) : (
            <>
              {"body" in p.lesson && <LessonBody lesson={p.lesson} />}
              {p.quiz && <Quiz key={lesson} token={token} lessonId={lesson} questions={p.quiz.questions} passPercent={p.quiz.passPercent} passed={p.passed} score={p.quiz.score} answers={p.quiz.answers} />}
              {!p.quiz && !p.passed && (
                <div className="mt-12 border-t border-border pt-8">
                  <DoneButton token={token} lessonId={lesson} />
                </div>
              )}
              {p.talk !== null && (
                <p className="mt-10 max-w-[68ch] border-t border-border pt-6 text-[16px]">
                  <Link href={`${base}/talk?lesson=${lesson}`} className="underline underline-offset-4 hover:text-muted-foreground">
                    {p.talk ? `Read ${p.talk === 1 ? "the post" : `${p.talk} posts`} about this lesson, or write one` : "Something not clear? Ask about this lesson"}
                  </Link>
                </p>
              )}
              <div className="mt-10 flex max-w-[68ch] flex-wrap justify-between gap-4 text-[15.5px]">
                {p.before ? <Link href={`${base}/${p.before}`} className="underline underline-offset-4 hover:text-muted-foreground">Previous lesson</Link> : <span />}
                {p.after && p.passed && <Link href={`${base}/${p.after.id}`} className="underline underline-offset-4 hover:text-muted-foreground">Next: {p.after.title}</Link>}
              </div>
            </>
          )}
        </main>
      </div>
    </LearnFrame>
  );
}
