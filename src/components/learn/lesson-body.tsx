import { ExternalLink } from "lucide-react";
import { RichText } from "./rich-text";

export type LessonContent = { title: string; embed: string | null; body: string; image: string; links: { label: string; url: string }[] };

/** What a lesson says. The editor draws the same thing, so its preview is the real one. */
export function LessonBody({ lesson: l }: { lesson: LessonContent }) {
  return (
    <div className="space-y-8">
      {l.embed && <iframe src={l.embed} title={`Video: ${l.title || "lesson"}`} loading="lazy" allow="fullscreen; picture-in-picture; encrypted-media" allowFullScreen referrerPolicy="strict-origin-when-cross-origin" className="aspect-video w-full rounded-lg border-0 bg-surface-2" />}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {l.image && <img src={`/api/page-image/${l.image}`} alt="" className="h-auto max-h-[70dvh] w-auto max-w-full rounded-lg" />}
      {l.body.trim() && <RichText body={l.body} />}
      {l.links.length > 0 && (
        <ul className="max-w-[68ch] divide-y divide-border border-y border-border">
          {l.links.map((x, i) => (
            <li key={i}>
              <a href={x.url} target="_blank" rel="noreferrer noopener" className="flex min-h-12 items-center justify-between gap-4 py-2 text-[16px] hover:underline">
                {x.label} <ExternalLink className="size-4 shrink-0 text-muted-foreground" aria-hidden />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
