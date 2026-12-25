import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Award, MessagesSquare } from "lucide-react";
import { LearnFrame, LearnTitle, Progress } from "@/components/learn/frame";
import { Outline } from "@/components/learn/outline";
import { buttonVariants } from "@/components/ui/button";
import { formatInTz } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { endedPlace, learnerCourse } from "@/server/domain/courses/learn";
import { BackToSquall, Seen } from "./parts";

type Props = { params: Promise<{ token: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await learnerCourse((await params).token);
  return { title: { absolute: c ? `${c.course.title} | ${c.org.name}` : "Page not found" } };
}

/** Someone's own course: where they are and what's next. */
export default async function LearnerCoursePage({ params }: Props) {
  const { token } = await params;
  const c = await learnerCourse(token);
  if (!c) {
    const e = await endedPlace(token);
    if (!e) notFound();
    return (
      <LearnFrame org={e.org} aside={null}>
        <main className="mx-auto w-full max-w-[1000px] px-5 py-10 sm:px-8 sm:py-14">
          <LearnTitle big>{e.title}</LearnTitle>
          <p className="mt-4 max-w-[40rem] text-heading leading-relaxed text-muted-foreground">
            Your place ended when the payments for it stopped. What you did is kept, so you can go on where you left off if you order it again.
            {e.email && <> Questions? Write to <a href={`mailto:${e.email}`} className="underline underline-offset-4">{e.email}</a>.</>}
          </p>
        </main>
      </LearnFrame>
    );
  }
  const base = `/learn/c/${token}`;
  const all = c.sections.flatMap((s) => s.lessons);
  const next = all.find((l) => l.id === c.next);
  const finished = c.done === c.total;
  const waiting = !next && !finished ? all.flatMap((l) => (l.lock?.kind === "date" ? [l.lock.opensAt] : [])).sort()[0] : null;
  return (
    <LearnFrame org={c.org} aside={c.inApp ? <BackToSquall /> : null}>
      <Seen token={token} />
      <main className="mx-auto w-full max-w-[1000px] px-5 py-10 sm:px-8 sm:py-14">
        <div className="max-w-[40rem]">
          <LearnTitle big>{c.course.title}</LearnTitle>
          {c.course.summary && <p className="mt-4 whitespace-pre-line text-heading leading-relaxed text-muted-foreground">{c.course.summary}</p>}
          <Progress done={c.done} total={c.total} className="mt-7" />
          <div className="mt-6 flex flex-wrap items-center gap-3">
            {next && (
              <Link href={`${base}/${next.id}`} className={buttonVariants({ size: "lg" })}>
                {c.done ? `Continue: ${next.title}` : "Start the first lesson"}
              </Link>
            )}
            {c.certificate && (
              <Link href={`${base}/certificate`} className={cn(buttonVariants({ size: "lg", variant: finished ? "primary" : "secondary" }))}>
                <Award /> Your certificate
              </Link>
            )}
            {c.talk !== null && (
              <Link href={`${base}/talk`} className={buttonVariants({ size: "lg", variant: "secondary" })}>
                <MessagesSquare /> Discussion{c.talk ? ` (${c.talk})` : ""}
              </Link>
            )}
          </div>
          {finished && <p className="mt-4 text-title">You&apos;ve finished every lesson. They stay open if you want to look something up.</p>}
          {waiting && <p className="mt-4 text-title">You&apos;re up to date. The next lesson opens {formatInTz(waiting, c.org.timezone, "EEEE, MMMM d")}.</p>}
        </div>
        <div className="mt-12 max-w-[40rem]">
          <Outline sections={c.sections} tz={c.org.timezone} href={(l) => `${base}/${l.id}`} current={next?.id} />
        </div>
      </main>
    </LearnFrame>
  );
}
