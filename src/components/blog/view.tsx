import type { CSSProperties, ReactNode } from "react";
import Link from "next/link";
import { HEADLINE } from "@/components/landing/fonts";
import { PageFormView } from "@/components/landing/page-form";
import { RichText } from "@/components/learn/rich-text";
import { articlePieces } from "@/lib/blog";
import { formatInTz } from "@/lib/dates";
import { pageTokens, type PageField, type PageStyle } from "@/lib/landing-pages";
import { formatPhone } from "@/lib/phone";
import { cn } from "@/lib/utils";

export type BlogFace = { title: string; slug: string; intro: string | null; style: PageStyle };
export type OrgFace = { name: string; phone: string | null; timezone: string; logoUrl: string | null };
export type Card = { slug: string; title: string; summary: string; coverId: string | null; coverAlt: string; topic: string | null; publishedAt: Date; minutes: number };
export type NextStep = { title: string | null; body: string | null } & ({ kind: "form"; form: { slug: string; name: string; form: { fields: PageField[]; button: string; consent: string } } } | { kind: "link"; href: string; button: string });

const wrap = "mx-auto w-full max-w-[1080px] px-5 @3xl:px-8";
/** The reading column. Everything in a post shares its left edge. */
const column = "mx-auto w-full max-w-[760px] px-5 @3xl:px-8";
const pic = (id: string) => `/api/page-image/${id}`;

/** Sizes follow the width of the box, not the window, so the editor can show it small. */
export function BlogFrame({ blog, org, children }: { blog: BlogFace; org: OrgFace; children: ReactNode }) {
  const home = `/blog/${blog.slug}`;
  return (
    <div style={pageTokens(blog.style) as CSSProperties} className="@container flex min-h-full flex-col bg-background text-foreground">
      <header className={blog.style.look === "color" ? "bg-[var(--page-accent)] text-[var(--page-on-accent)]" : "border-b border-border"}>
        <div className={cn(wrap, "flex items-center justify-between gap-4 py-4")}>
          <Link href={home} prefetch={false} className="flex min-w-0 items-center gap-3 underline-offset-4 hover:underline">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {org.logoUrl && <img src={org.logoUrl} alt="" className="size-9 shrink-0 rounded-md bg-white object-contain" />}
            <span className="truncate text-[16px] font-semibold">{org.name}</span>
          </Link>
          {org.phone && (
            <a href={`tel:+1${org.phone}`} className="shrink-0 py-2 text-[15.5px] font-medium tabular-nums underline-offset-4 hover:underline">
              {formatPhone(org.phone)}
            </a>
          )}
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-border">
        <div className={cn(wrap, "flex flex-wrap justify-between gap-x-6 gap-y-2 py-7 text-[14px] text-muted-foreground")}>
          <span>{[org.name, org.phone ? formatPhone(org.phone) : null].filter(Boolean).join(", ")}</span>
          <a href={`${home}/feed.xml`} className="underline-offset-4 hover:underline">
            RSS feed
          </a>
        </div>
      </footer>
    </div>
  );
}

const When = ({ at, tz }: { at: Date; tz: string }) => <time dateTime={at.toISOString()}>{formatInTz(at, tz, "MMMM d, yyyy")}</time>;

/** Posts as a plain list: when, what, and a picture if there is one. */
export function PostList({ posts, blog, tz, as: H = "h2" }: { posts: Card[]; blog: BlogFace; tz: string; as?: "h2" | "h3" }) {
  return (
    <ul className="divide-y divide-border border-y border-border">
      {posts.map((p) => (
        <li key={p.slug} className="group relative grid gap-x-8 gap-y-2 py-7 @3xl:grid-cols-[9rem_minmax(0,1fr)_11rem]">
          <p className="text-[14.5px] text-muted-foreground @max-3xl:order-3">
            <When at={p.publishedAt} tz={tz} />
            <span className="@3xl:block">
              <span className="@3xl:hidden">, </span>
              {p.minutes} min read
            </span>
          </p>
          <div className={cn("min-w-0", !p.coverId && "@3xl:col-span-2")}>
            <H className="text-balance text-[21px] font-semibold leading-snug">
              <Link href={`/blog/${blog.slug}/${p.slug}`} prefetch={false} className="underline-offset-4 after:absolute after:inset-0 group-hover:underline">
                {p.title}
              </Link>
            </H>
            <p className="mt-2 max-w-[60ch] text-[16.5px] leading-relaxed text-muted-foreground">{p.summary}</p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {p.coverId && <img src={pic(p.coverId)} alt="" loading="lazy" className="aspect-[3/2] w-full rounded-md object-cover @max-3xl:order-first @max-3xl:mb-2" />}
        </li>
      ))}
    </ul>
  );
}

/** The newest post, given room at the top of the list. */
export function LeadPost({ post: p, blog, tz }: { post: Card; blog: BlogFace; tz: string }) {
  const h = HEADLINE[blog.style.type];
  return (
    <article className={cn("group relative grid items-center gap-x-12 gap-y-6", p.coverId && "@3xl:grid-cols-[1.25fr_1fr]")}>
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {p.coverId && <img src={pic(p.coverId)} alt={p.coverAlt} className="aspect-[3/2] w-full rounded-lg object-cover" />}
      <div>
        <h2 className={cn(h.face, h.head, "text-balance", !p.coverId && "max-w-[26ch]")}>
          <Link href={`/blog/${blog.slug}/${p.slug}`} prefetch={false} className="underline-offset-4 after:absolute after:inset-0 group-hover:underline">
            {p.title}
          </Link>
        </h2>
        <p className="mt-4 max-w-[60ch] text-[17.5px] leading-relaxed text-muted-foreground">{p.summary}</p>
        <p className="mt-4 text-[14.5px] text-muted-foreground">
          <When at={p.publishedAt} tz={tz} />, {p.minutes} min read
        </p>
      </div>
    </article>
  );
}

function Article({ body }: { body: string }) {
  return (
    <div className="space-y-8">
      {articlePieces(body).map((p, i) => {
        if (p.kind === "text") return p.body.trim() ? <RichText key={i} body={p.body} /> : null;
        // eslint-disable-next-line @next/next/no-img-element
        if (p.kind === "picture") return <img key={i} src={pic(p.id)} alt={p.alt} loading="lazy" className="h-auto max-h-[80dvh] w-auto max-w-full rounded-lg" />;
        if (p.kind === "video") return <iframe key={i} src={p.src} title="Video" loading="lazy" allow="fullscreen; picture-in-picture; encrypted-media" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" className="aspect-video w-full rounded-lg border-0 bg-surface-2" />;
        return (
          <blockquote key={i} className="max-w-[46ch] text-balance text-[22px] font-medium leading-snug [&_*]:!text-[22px] [&_*]:!leading-snug">
            <RichText body={p.body} />
          </blockquote>
        );
      })}
    </div>
  );
}

/** One post as visitors read it. The editor draws the same component. */
export function PostView({ blog, org, post: p, more, next, preview }: { blog: BlogFace; org: OrgFace; post: Omit<Card, "slug" | "summary"> & { body: string; author: string | null }; more: Card[]; next: NextStep | null; preview?: boolean }) {
  const h = HEADLINE[blog.style.type];
  return (
    <BlogFrame blog={blog} org={org}>
      <article>
        <header className={cn(column, "pb-8 pt-10 @3xl:pt-16")}>
          <h1 className={cn(h.face, "text-balance text-[33px] leading-[1.1] @3xl:text-[48px]", blog.style.type === "sign" && "text-[42px] leading-none @3xl:text-[60px]")}>{p.title}</h1>
          <p className="mt-5 text-[15.5px] text-muted-foreground">
            {p.author && `By ${p.author}, `}
            <When at={p.publishedAt} tz={org.timezone} />, {p.minutes} min read
            {p.topic && (
              <>
                {". In "}
                <Link href={`/blog/${blog.slug}?topic=${encodeURIComponent(p.topic)}`} prefetch={false} className="text-foreground underline underline-offset-4">
                  {p.topic}
                </Link>
              </>
            )}
          </p>
        </header>
        <div className={cn(column, "pb-14 @3xl:pb-20")}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {p.coverId && <img src={pic(p.coverId)} alt={p.coverAlt} className="mb-10 aspect-[16/9] w-full rounded-lg object-cover" />}
          <Article body={p.body} />
        </div>
      </article>
      {next && (
        <section className="bg-surface-2">
          <div className={cn(column, "py-12 @3xl:py-16")}>
            {next.title && <h2 className={cn(h.face, h.head, "text-balance")}>{next.title}</h2>}
            {next.body && <p className="mt-3 max-w-[60ch] whitespace-pre-wrap text-[17px] leading-relaxed text-muted-foreground">{next.body}</p>}
            {next.kind === "form" ? (
              <div className={cn("rounded-lg border border-border bg-surface p-5 @3xl:p-7", (next.title || next.body) && "mt-7")}>
                <PageFormView slug={next.form.slug} name={next.form.name} form={next.form.form} orgName={org.name} uid="post" preview={preview} from={{ source: "Blog", campaign: p.title }} />
              </div>
            ) : (
              <a href={next.href} className={cn("inline-flex min-h-12 items-center justify-center rounded-md bg-primary px-6 py-2.5 text-[16px] font-medium text-primary-foreground", (next.title || next.body) && "mt-7")}>
                {next.button}
              </a>
            )}
          </div>
        </section>
      )}
      {more.length > 0 && (
        <section className={cn(wrap, "py-14 @3xl:py-20")}>
          <h2 className={cn(h.face, h.head, "mb-6")}>Read next</h2>
          <PostList posts={more} blog={blog} tz={org.timezone} as="h3" />
        </section>
      )}
    </BlogFrame>
  );
}

export { wrap as blogWrap };
