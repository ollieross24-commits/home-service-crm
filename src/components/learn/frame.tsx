import type { CSSProperties, ReactNode } from "react";
import { HEADLINE } from "@/components/landing/fonts";
import { DEFAULT_STYLE, pageTokens } from "@/lib/landing-pages";
import { cn } from "@/lib/utils";

export type OrgFace = { name: string; logoUrl: string | null; accent: string | null };

/** The agency's own colors and name around a course, always light so it reads like paper. */
export function LearnFrame({ org, children, aside, wide }: { org: OrgFace; children: ReactNode; aside?: ReactNode; wide?: boolean }) {
  const accent = org.accent && /^#[0-9a-f]{6}$/i.test(org.accent) ? org.accent : DEFAULT_STYLE.accent;
  return (
    <div style={pageTokens({ ...DEFAULT_STYLE, accent }) as CSSProperties} className="min-h-dvh bg-background text-foreground print:bg-white">
      <header className="border-b border-border print:hidden">
        <div className={cn("mx-auto flex min-h-16 w-full items-center justify-between gap-4 px-5 py-3 sm:px-8", wide ? "max-w-[1180px]" : "max-w-[1000px]")}>
          <div className="flex min-w-0 items-center gap-3">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {org.logoUrl && <img src={org.logoUrl} alt="" className="size-9 rounded-md object-contain" />}
            <p className="truncate text-[15px] font-medium">{org.name}</p>
          </div>
          {aside}
        </div>
      </header>
      {children}
    </div>
  );
}

/** Titles of courses and lessons. A slab serif, like the cover of a workbook. */
export const LearnTitle = ({ children, className, big }: { children: ReactNode; className?: string; big?: boolean }) => (
  <h1 className={cn(HEADLINE.slab.face, "text-balance", big ? "text-[32px] leading-[1.12] sm:text-[44px]" : "text-[27px] leading-[1.18] sm:text-[34px]", className)}>{children}</h1>
);

/** How far along, as a bar with the count beside it. */
export function Progress({ done, total, className }: { done: number; total: number; className?: string }) {
  const share = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className={cn("flex items-center gap-3", className)}>
      <div role="progressbar" aria-label="Lessons done" aria-valuemin={0} aria-valuemax={total} aria-valuenow={done} className="h-2 flex-1 overflow-hidden rounded-full bg-surface-2">
        <div className="h-full rounded-full bg-primary" style={{ width: `${share}%` }} />
      </div>
      <p className="shrink-0 text-[14px] tabular-nums text-muted-foreground">
        {done} of {total} done
      </p>
    </div>
  );
}
