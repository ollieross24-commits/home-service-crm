import type { Metadata } from "next";
import { cache } from "react";
import { cookies } from "next/headers";
import Link from "next/link";
import { notFound } from "next/navigation";
import { LearnFrame, LearnTitle, Progress } from "@/components/learn/frame";
import { Outline } from "@/components/learn/outline";
import { buttonVariants } from "@/components/ui/button";
import { sizeText } from "@/lib/courses";
import { cn } from "@/lib/utils";
import { learnerCourse, publicCourse } from "@/server/domain/courses/learn";
import { JoinForm } from "./join-form";

type Props = { params: Promise<{ slug: string }> };
const load = cache(publicCourse);

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const c = await load((await params).slug);
  if (!c) return { title: "Page not found" };
  return { title: { absolute: `${c.title} | ${c.org.name}` }, description: c.summary ?? undefined, openGraph: { title: c.title, description: c.summary ?? undefined, siteName: c.org.name, type: "website", images: c.coverId ? [`/api/page-image/${c.coverId}`] : undefined } };
}

/** What's in a course, and where people join it. */
export default async function CoursePage({ params }: Props) {
  const { slug } = await params;
  const c = await load(slug);
  if (!c) notFound();
  // Joined on this device before: offer to carry on instead of asking again.
  const token = (await cookies()).get("squall_course")?.value;
  const mine = token ? await learnerCourse(token) : null;
  const back = mine?.course.id === c.id ? mine : null;
  return (
    <LearnFrame org={c.org}>
      <main className="mx-auto grid w-full max-w-[1000px] gap-x-14 gap-y-10 px-5 py-10 sm:px-8 sm:py-14 md:grid-cols-[1.25fr_1fr]">
        <div className="md:col-span-2 md:max-w-[40rem]">
          <LearnTitle big>{c.title}</LearnTitle>
          {c.summary && <p className="mt-4 whitespace-pre-line text-heading leading-relaxed text-muted-foreground">{c.summary}</p>}
          <p className="mt-4 text-lead">Free. {sizeText(c.sections)}{c.certificate ? ", with a certificate at the end" : ""}.</p>
        </div>
        <div className="md:order-2">
          <div className="rounded-lg border border-border p-5 sm:p-6 md:sticky md:top-6">
            {back ? (
              <>
                <h2 className="text-heading font-semibold">Pick up where you left off</h2>
                <Progress done={back.done} total={back.total} className="mt-4" />
                <Link href={`/learn/c/${token}`} className={cn(buttonVariants({ size: "lg" }), "mt-5 w-full")}>
                  Open the course
                </Link>
              </>
            ) : (
              <JoinForm slug={slug} agency={c.org.name} />
            )}
          </div>
        </div>
        <div className="md:order-1">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {c.coverId && <img src={`/api/page-image/${c.coverId}`} alt="" className="mb-9 aspect-video w-full rounded-lg object-cover" />}
          <Outline sections={c.sections} tz={c.org.timezone} href={(l) => (l.preview ? `/learn/${slug}/${l.id}` : null)} />
        </div>
      </main>
    </LearnFrame>
  );
}
