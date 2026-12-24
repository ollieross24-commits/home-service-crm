import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronLeft } from "lucide-react";
import { LearnFrame, LearnTitle } from "@/components/learn/frame";
import { RichText } from "@/components/learn/rich-text";
import { TimeAgo } from "@/components/ui/time-ago";
import { repliesText } from "@/lib/course-talk";
import { talkThread, type TalkPost } from "@/server/domain/courses/talk";
import { BackToSquall, Seen } from "../../parts";
import { PostActions, Reply } from "../parts";

type Props = { params: Promise<{ token: string; post: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { token, post } = await params;
  const t = await talkThread(token, post);
  return { title: { absolute: t ? (t.post.title ?? "Discussion") : "Page not found" } };
}

const Who = ({ p, agency }: { p: TalkPost; agency: string }) => (
  <p className="flex flex-wrap items-baseline gap-x-2.5 text-[15px]">
    <span className="font-semibold">{p.mine ? "You" : p.by}</span>
    {p.agency && p.by !== agency && <span className="font-medium text-[var(--page-ink)]">{agency}</span>}
    <span className="text-[14px] text-muted-foreground">
      <TimeAgo date={p.at} />
    </span>
  </p>
);
/** The agency can use headings and links. Everybody else's words are shown exactly as typed. */
const Words = ({ p }: { p: TalkPost }) => (p.agency ? <RichText body={p.body} /> : <p className="max-w-[68ch] whitespace-pre-line break-words text-[17px] leading-[1.65]">{p.body}</p>);

export default async function ThreadPage({ params }: Props) {
  const { token, post } = await params;
  const t = await talkThread(token, post);
  if (!t) notFound();
  const base = `/learn/c/${token}`;
  const p = t.post;
  const waiting = (what: string) => `Only you see this ${what} until ${t.org.name} says it's OK. That's only for the first thing you write.`;
  return (
    <LearnFrame org={t.org} aside={t.inApp ? <BackToSquall /> : null}>
      <Seen token={token} />
      <main className="mx-auto w-full max-w-[1000px] px-5 py-8 sm:px-8 sm:py-12">
        <div className="max-w-[44rem]">
          <Link href={`${base}/talk`} className="mb-6 inline-flex min-h-11 items-center gap-1 text-[15px] text-muted-foreground hover:text-foreground">
            <ChevronLeft className="size-4" aria-hidden /> Discussion
          </Link>
          <article>
            <LearnTitle className="mb-5 break-words">{p.title ?? "Taken down by whoever wrote it"}</LearnTitle>
            {p.title && (
              <>
                <Who p={p} agency={t.org.name} />
                {p.lesson && (
                  <p className="mt-1 text-[14.5px] text-muted-foreground">
                    About{" "}
                    <Link href={`${base}/${p.lesson.id}`} className="underline underline-offset-4 hover:text-foreground">
                      {p.lesson.title}
                    </Link>
                  </p>
                )}
                {p.waiting && <p className="mt-4 rounded-md bg-surface-2 px-4 py-3 text-[15px]">{waiting("post")}</p>}
                <div className="mt-4">
                  <Words p={p} />
                </div>
                <PostActions token={token} id={p.id} mine={p.mine} helped={p.helped} thanked={p.thanked} waiting={p.waiting} home={`${base}/talk`} />
              </>
            )}
          </article>
          <section aria-label="Replies" className="mt-8 border-t border-border pt-6">
            <h2 className="text-[18px] font-semibold">{t.replies.length ? repliesText(t.replies.length) : "No replies yet"}</h2>
            {t.replies.length > 0 && (
              <ol className="mt-1 divide-y divide-border">
                {t.replies.map((r) => (
                  <li key={r.id} className="pb-3 pt-5">
                    <Who p={r} agency={t.org.name} />
                    {r.waiting && <p className="mt-3 rounded-md bg-surface-2 px-4 py-3 text-[15px]">{waiting("reply")}</p>}
                    <div className="mt-2">
                      <Words p={r} />
                    </div>
                    <PostActions token={token} id={r.id} mine={r.mine} helped={r.helped} thanked={r.thanked} waiting={r.waiting} />
                  </li>
                ))}
              </ol>
            )}
          </section>
          <div className="mt-6 border-t border-border pt-6">
            {t.me.muted ? <p className="text-[15.5px] text-muted-foreground">{t.org.name} turned off writing for you. You can still read everything.</p> : <Reply token={token} postId={p.id} />}
          </div>
        </div>
      </main>
    </LearnFrame>
  );
}
