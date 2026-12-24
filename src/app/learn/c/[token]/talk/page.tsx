import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft, Pin } from "lucide-react";
import { LearnFrame, LearnTitle } from "@/components/learn/frame";
import { TimeAgo } from "@/components/ui/time-ago";
import { repliesText } from "@/lib/course-talk";
import { talkPage } from "@/server/domain/courses/talk";
import { BackToSquall, Seen } from "../parts";
import { AlertsChoice, NewPost } from "./parts";

type Props = { params: Promise<{ token: string }>; searchParams: Promise<{ lesson?: string | string[]; page?: string | string[] }> };

export const metadata: Metadata = { title: { absolute: "Discussion" } };

/** Everything people taking the course wrote to each other. */
export default async function TalkPage({ params, searchParams }: Props) {
  const [{ token }, q] = await Promise.all([params, searchParams]);
  const t = await talkPage(token, { lesson: typeof q.lesson === "string" ? q.lesson : undefined, page: Number(q.page) || 1 });
  if (!t) notFound();
  const base = `/learn/c/${token}`;
  const at = (page: number) => `${base}/talk?${new URLSearchParams({ ...(t.lesson ? { lesson: t.lesson.id } : {}), page: String(page) })}`;
  return (
    <LearnFrame org={t.org} aside={t.inApp ? <BackToSquall /> : null}>
      <Seen token={token} />
      <main className="mx-auto w-full max-w-[1000px] px-5 py-8 sm:px-8 sm:py-12">
        <div className="max-w-[44rem]">
          <Link href={base} className="mb-6 inline-flex min-h-11 items-center gap-1 text-[15px] text-muted-foreground hover:text-foreground">
            <ChevronLeft className="size-4" aria-hidden /> {t.course.title}
          </Link>
          <LearnTitle>Discussion</LearnTitle>
          <p className="mt-3 text-[16.5px] leading-relaxed text-muted-foreground">
            Ask a question, or help somebody else. {t.org.name} reads it too. {!t.me.muted && `The others see you as ${t.me.name}`}
          </p>
          <div className="mt-7">
            {t.me.muted ? (
              <p className="rounded-md bg-surface-2 px-4 py-3 text-[15.5px]">{t.org.name} turned off writing for you. You can still read everything.</p>
            ) : (
              <NewPost key={t.lesson?.id ?? "all"} token={token} lessons={t.lessons} lesson={t.lesson?.id ?? null} alerts={t.me.alerts} startOpen={!t.posts.length} />
            )}
          </div>
          {t.lesson && (
            <p className="mt-9 text-[15.5px]">
              Only posts about <span className="font-medium">{t.lesson.title}</span>.{" "}
              <Link href={`${base}/talk`} className="underline underline-offset-4">
                See all of them
              </Link>
            </p>
          )}
          {t.posts.length === 0 ? (
            <p className="mt-9 text-[16px] text-muted-foreground">{t.lesson ? "Nobody has written about this lesson yet." : "Nobody has written yet. If something isn't clear to you, it probably isn't to others either."}</p>
          ) : (
            <ul className={`${t.lesson ? "mt-3" : "mt-9"} divide-y divide-border border-y border-border`}>
              {t.posts.map((p) => (
                <li key={p.id} className="group relative py-5">
                  <h2 className="text-balance text-[18px] font-semibold leading-snug">
                    <Link href={`${base}/talk/${p.id}`} prefetch={false} className="underline-offset-4 after:absolute after:inset-0 group-hover:underline">
                      {p.title ?? "Taken down by whoever wrote it"}
                    </Link>
                  </h2>
                  {p.body && <p className="mt-1 text-[15.5px] leading-relaxed text-muted-foreground">{p.body}</p>}
                  <p className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-[14px] text-muted-foreground">
                    {p.pinned && (
                      <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                        <Pin className="size-3.5" aria-hidden /> Pinned
                      </span>
                    )}
                    <span className={p.replies ? "font-medium text-foreground" : undefined}>{p.replies ? repliesText(p.replies) : "No replies yet"}</span>
                    <span>
                      {p.by && `${p.by}, `}
                      <TimeAgo date={p.at} />
                    </span>
                    {p.lesson && !t.lesson && <span className="min-w-0 truncate">About {p.lesson.title}</span>}
                    {p.waiting && <span className="text-foreground">Waiting for {t.org.name} to say it&apos;s OK</span>}
                  </p>
                </li>
              ))}
            </ul>
          )}
          {t.pages > 1 && (
            <nav aria-label="More posts" className="mt-5 flex items-center justify-between gap-4 text-[15.5px]">
              {t.page > 1 ? <Link href={at(t.page - 1)} className="py-2 underline underline-offset-4">Newer</Link> : <span />}
              <span className="text-[14px] tabular-nums text-muted-foreground">
                Page {t.page} of {t.pages}
              </span>
              {t.page < t.pages ? <Link href={at(t.page + 1)} className="py-2 underline underline-offset-4">Older</Link> : <span />}
            </nav>
          )}
          {t.me.alerts && <AlertsChoice key={String(t.me.alerts.on)} token={token} alerts={t.me.alerts} />}
        </div>
      </main>
    </LearnFrame>
  );
}
