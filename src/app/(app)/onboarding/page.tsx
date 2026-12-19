import type { Metadata } from "next";
import Link from "next/link";
import { ChevronLeft, CircleCheck, Download, ExternalLink, FileSignature, ListChecks, PlayCircle } from "lucide-react";
import { requireActor } from "@/server/auth/context";
import { myOnboarding } from "@/server/domain/team/hub";
import { Card } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { formatInTz } from "@/lib/dates";
import { cn } from "@/lib/utils";
import { CompleteItem } from "./complete-item";
import { SignAgreements } from "./sign-agreements";

export const metadata: Metadata = { title: "Getting started" };

/** Turn a share link into something that plays inline. Anything we don't recognise opens in a new tab instead. */
function embedUrl(url: string | null): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    const host = u.hostname.replace(/^www\.|^m\./, "");
    if (host === "youtu.be") return `https://www.youtube-nocookie.com/embed/${u.pathname.slice(1)}`;
    if (host === "youtube.com") {
      const v = u.searchParams.get("v") ?? u.pathname.match(/\/(?:shorts|embed)\/([\w-]+)/)?.[1];
      return v ? `https://www.youtube-nocookie.com/embed/${v}` : null;
    }
    if (host === "vimeo.com") {
      const id = u.pathname.match(/\/(\d+)/)?.[1];
      return id ? `https://player.vimeo.com/video/${id}` : null;
    }
    if (host === "loom.com") {
      const id = u.pathname.match(/\/share\/([\w-]+)/)?.[1];
      return id ? `https://www.loom.com/embed/${id}` : null;
    }
    return null;
  } catch {
    return null;
  }
}

const ICON = { agreement: FileSignature, video: PlayCircle, task: ListChecks } as const;
const VERB = { agreement: "Read and sign", video: "Watch", task: "Do" } as const;

export default async function OnboardingPage() {
  const actor = await requireActor();
  const { items, done, signer, companyName } = await myOnboarding(actor);
  const doneById = new Map(done.map((d) => [d.itemId, d]));
  const required = items.filter((i) => i.required);
  const requiredDone = required.filter((i) => doneById.has(i.id)).length;
  const pct = required.length ? Math.round((requiredDone / required.length) * 100) : 100;
  const firstOpen = items.find((i) => !doneById.has(i.id))?.id;
  const toSign = items.filter((i) => i.kind === "agreement" && !doneById.has(i.id));

  return (
    <div className="mx-auto max-w-2xl space-y-5">
      <Link href="/field" className="inline-flex items-center gap-1 text-[13px] text-muted-foreground hover:text-foreground">
        <ChevronLeft className="size-4" aria-hidden /> My day
      </Link>
      <header className="space-y-3">
        <div>
          <h1 className="text-[24px] font-semibold tracking-tight">Getting started at {companyName}</h1>
          <p className="text-[14px] text-muted-foreground">
            {items.length === 0
              ? "Nothing to do here yet."
              : requiredDone === required.length
                ? "You're all set. Thanks for getting through it."
                : `${required.length - requiredDone} of ${required.length} required steps left.`}
          </p>
        </div>
        {required.length > 0 && (
          <div className="h-2 overflow-hidden rounded-full bg-surface-2" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="Onboarding progress">
            <div className="h-full rounded-full bg-primary transition-[width]" style={{ width: `${pct}%` }} />
          </div>
        )}
      </header>

      {items.length === 0 ? (
        <Card>
          <EmptyState icon={<ListChecks />} title="No onboarding steps" description="When your manager adds agreements or training videos, they'll show up here." />
        </Card>
      ) : (
        <ol className="space-y-3">
          {items.map((item, i) => {
            const d = doneById.get(item.id);
            const Icon = ICON[item.kind];
            const player = item.kind === "video" ? embedUrl(item.url) : null;
            return (
              <li key={item.id}>
                <Card className={cn("overflow-hidden", d && "opacity-80")}>
                  <details open={item.id === firstOpen} className="group">
                    <summary className="flex cursor-pointer list-none items-center gap-3 p-4 [&::-webkit-details-marker]:hidden">
                      <span className={cn("grid size-9 shrink-0 place-items-center rounded-full", d ? "bg-success/15 text-success" : "bg-surface-2 text-muted-foreground")}>
                        {d ? <CircleCheck className="size-5" aria-hidden /> : <Icon className="size-5" aria-hidden />}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block text-[15px] font-semibold">
                          <span className="sr-only">Step {i + 1}: </span>
                          {item.title}
                        </span>
                        <span className="block text-[12.5px] text-muted-foreground">
                          {d
                            ? `${item.kind === "agreement" ? `Signed as ${d.signedName}` : "Done"} on ${formatInTz(d.completedAt, actor.timezone, "MMM d, yyyy")}`
                            : `${VERB[item.kind]}${item.required ? "" : " (optional)"}`}
                        </span>
                      </span>
                    </summary>
                    <div className="space-y-4 border-t border-border p-4">
                      {player ? (
                        <div className="aspect-video overflow-hidden rounded-lg bg-black">
                          <iframe src={player} title={item.title} className="size-full" allow="fullscreen; picture-in-picture" allowFullScreen loading="lazy" />
                        </div>
                      ) : item.kind === "video" && item.url ? (
                        <a href={item.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-2 text-[14px] font-medium text-primary underline-offset-4 hover:underline">
                          <PlayCircle className="size-4" aria-hidden /> Open the video
                        </a>
                      ) : null}
                      {item.kind === "agreement" ? (
                        <div className="space-y-3">
                          {item.fileKey && (
                            <>
                              <a href={`/api/onboarding/${item.id}/file`} target="_blank" rel="noreferrer" className="inline-flex min-h-10 items-center gap-2 text-[14px] font-medium text-primary underline-offset-4 hover:underline">
                                <ExternalLink className="size-4" aria-hidden /> Open the PDF to read it
                              </a>
                              <iframe src={`/api/onboarding/${item.id}/file`} title={item.title} className="hidden h-[32rem] w-full rounded-lg border border-border sm:block" loading="lazy" />
                            </>
                          )}
                          {(d?.signedBody ?? item.body) && !(item.fileKey && d) && (
                            <div className="max-h-80 overflow-y-auto whitespace-pre-wrap rounded-lg border border-border bg-surface-2/50 p-4 text-[14px] leading-relaxed">
                              {d?.signedBody ?? item.body}
                            </div>
                          )}
                          {signer && (
                            <p className="text-[13px] text-muted-foreground">
                              For {companyName}: {signer.name}
                              {signer.title ? `, ${signer.title}` : ""}
                            </p>
                          )}
                          {d && (
                            <a href={`/api/onboarding/${item.id}/signed/${d.userId}`} className="inline-flex min-h-10 items-center gap-2 text-[14px] font-medium text-primary underline-offset-4 hover:underline">
                              <Download className="size-4" aria-hidden /> Download your signed copy (PDF)
                            </a>
                          )}
                        </div>
                      ) : (
                        item.body && <p className="whitespace-pre-wrap text-[14px] leading-relaxed text-muted-foreground">{item.body}</p>
                      )}
                      {!d && item.kind !== "agreement" && <CompleteItem itemId={item.id} kind={item.kind} />}
                    </div>
                  </details>
                </Card>
              </li>
            );
          })}
        </ol>
      )}
      {toSign.length > 0 && <SignAgreements items={toSign.map((i) => ({ id: i.id, title: i.title }))} name={actor.userName} />}
    </div>
  );
}
