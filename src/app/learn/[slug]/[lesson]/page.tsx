import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LearnFrame, LearnTitle } from "@/components/learn/frame";
import { LessonBody } from "@/components/learn/lesson-body";
import { buttonVariants } from "@/components/ui/button";
import { previewLesson } from "@/server/domain/courses/learn";

type Props = { params: Promise<{ slug: string; lesson: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { slug, lesson } = await params;
  const p = await previewLesson(slug, lesson);
  return { title: { absolute: p ? `${p.lesson.title} | ${p.org.name}` : "Page not found" } };
}

/** One lesson of a course that anyone can read before joining. */
export default async function PreviewLessonPage({ params }: Props) {
  const { slug, lesson } = await params;
  const p = await previewLesson(slug, lesson);
  if (!p) notFound();
  return (
    <LearnFrame org={p.org}>
      <main className="mx-auto w-full max-w-[1000px] px-5 py-10 sm:px-8 sm:py-14">
        <Link href={`/learn/${slug}`} className="text-[15px] text-muted-foreground underline underline-offset-4 hover:text-foreground">
          {p.course.title}
        </Link>
        <LearnTitle className="mb-8 mt-3">{p.lesson.title}</LearnTitle>
        <LessonBody lesson={p.lesson} />
        <div className="mt-12 border-t border-border pt-8">
          <p className="text-[17px]">{p.lesson.quiz ? "Join to take this lesson's quiz and open the rest." : "Join to open the rest of the lessons."} It&apos;s free.</p>
          <Link href={`/learn/${slug}`} className={`${buttonVariants({ size: "lg" })} mt-4`}>
            Join the course
          </Link>
        </div>
      </main>
    </LearnFrame>
  );
}
