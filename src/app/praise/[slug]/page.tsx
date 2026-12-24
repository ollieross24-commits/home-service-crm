import type { CSSProperties } from "react";
import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Star } from "lucide-react";
import { publicWall } from "@/server/domain/reviews";
import { cn } from "@/lib/utils";
import { TellHeight } from "./tell-height";

type Props = { params: Promise<{ slug: string }>; searchParams: Promise<{ embed?: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const w = await publicWall((await params).slug);
  return { title: w ? `What customers say about ${w.name}` : "Reviews", robots: { index: false } };
}

// The website around it decides light or dark, not the visitor's computer, so these colors are fixed.
const LIGHT = { "--ink": "#1a1d24", "--soft": "#5b6270", "--line": "#d5d9e0", "--star": "#d98a0b", "--none": "#c3c8d1" };
const DARK = { "--ink": "#eef1f6", "--soft": "#a1a9b8", "--line": "#384154", "--star": "#f5a524", "--none": "#4a5468" };

function Stars({ n, size }: { n: number; size: string }) {
  return (
    <span role="img" aria-label={`${n} out of 5 stars`} className="inline-flex gap-0.5">
      {[1, 2, 3, 4, 5].map((i) => (
        <Star key={i} aria-hidden strokeWidth={1.5} className={cn(size, i <= Math.round(n) ? "fill-current text-(--star)" : "text-(--none)")} />
      ))}
    </span>
  );
}

/** Reviews for the business's own website. It sits there in a frame, and works on its own as a link too. */
export default async function PraisePage({ params, searchParams }: Props) {
  const embed = (await searchParams).embed === "1";
  const w = await publicWall((await params).slug);
  if (!w) {
    if (!embed) notFound();
    return <Clear />;
  }
  if (!w.rows.length && embed) return <Clear />;
  return (
    <div id="wall" style={{ ...(w.dark ? DARK : LIGHT), ...(embed ? {} : { background: w.dark ? "#151a23" : "#ffffff" }) } as CSSProperties} className={cn("text-(--ink)", embed ? "py-1" : "min-h-dvh px-5 py-10")}>
      {embed && <Clear />}
      <div className={embed ? undefined : "mx-auto max-w-5xl"}>
        {!embed && <h1 className="mb-5 text-balance text-[26px] font-semibold leading-tight">What customers say about {w.name}</h1>}
        {w.total > 0 && (
          <p className="flex flex-wrap items-center gap-x-3 gap-y-1">
            <span className="text-[26px] font-semibold leading-none tabular-nums">{w.average.toFixed(1)}</span>
            <Stars n={w.average} size="size-5" />
            <span className="text-[14px] text-(--soft)">
              from {w.total} {w.total === 1 ? "rating" : "ratings"}
            </span>
          </p>
        )}
        {w.rows.length ? (
          <ul className="mt-5 gap-x-4 [column-width:17rem]">
            {w.rows.map((r) => (
              <li key={r.id} className="mb-4 break-inside-avoid rounded-lg border border-(--line) p-4">
                <Stars n={r.rating} size="size-4" />
                <blockquote className="mt-2 whitespace-pre-wrap break-words text-[15px] leading-6">{r.quote}</blockquote>
                <p className="mt-2 break-words text-[13.5px] text-(--soft)">{r.name}</p>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-5 text-[15px]">Nothing here yet.</p>
        )}
        {w.rows.length > 0 && <p className="text-[12.5px] leading-5 text-(--soft)">The average counts every rating. {w.name} picked which reviews show here.</p>}
      </div>
      {embed && <TellHeight of="wall" />}
    </div>
  );
}

/** Lets the website show through behind the frame, whatever theme the visitor's computer is set to. */
const Clear = () => <style>{`:root,:root.dark{color-scheme:light!important}html,body{background:transparent!important;min-height:0!important}`}</style>;
