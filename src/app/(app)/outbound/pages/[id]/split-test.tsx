"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Button, buttonVariants } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { formatInTz } from "@/lib/dates";
import { ENOUGH_VIEWS, rateOf, verdict, type Side } from "@/lib/split-test";
import { useRun } from "@/lib/use-run";
import { cn } from "@/lib/utils";
import { endTestAction, makeVersionAction, startTestAction } from "../actions";

type Counts = { id: string; viewsA: number; viewsB: number; sentA: number; sentB: number };
export type Test = Counts & { otherId: string | null; startedAt: string | null };
export type PastTest = Counts & { kept: Side; endedAt: string };

const percent = (views: number, sent: number) => (views ? `${(rateOf({ views, sent }) * 100).toFixed(1)}%` : "–");

/** Two versions of this page, shown to half the visitors each. */
export function SplitTest({ pageId, live, dirty, canEdit, tz, test, past }: { pageId: string; live: boolean; dirty: boolean; canEdit: boolean; tz: string; test: Test | null; past: PastTest[] }) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [keep, setKeep] = useState<Side | null>(null);
  const [dropping, setDropping] = useState(false);
  const open = (id: string) => (
    <Link href={`/outbound/pages/${id}`} className={buttonVariants({ variant: "secondary", size: "sm" })}>
      Open version B
    </Link>
  );
  const best = test?.startedAt ? verdict({ views: test.viewsA, sent: test.sentA }, { views: test.viewsB, sent: test.sentB }) : null;
  const end = (side: Side, said: string) => run(() => endTestAction(pageId, side, said), () => { setKeep(null); setDropping(false); });

  return (
    <div className="space-y-5 text-[13.5px]">
      {!test && (
        <div className="space-y-3">
          <p className="leading-6 text-muted-foreground">Not sure which headline or offer works better? Make a second version, and half your visitors see each one. You see which brings in more answers.</p>
          {canEdit && (
            <Button size="sm" loading={pending} disabled={dirty} onClick={() => run(() => makeVersionAction(pageId), (r) => router.push(`/outbound/pages/${(r.data as { id: string }).id}`))}>
              Make version B
            </Button>
          )}
          {canEdit && dirty && <p className="text-[12.5px] text-muted-foreground">Save this page first.</p>}
        </div>
      )}
      {test && !test.startedAt && (
        <div className="space-y-3">
          <p className="leading-6 text-muted-foreground">{test.otherId ? "Version B is ready to change. Visitors only see it once you start the test. Changing one thing at a time tells you the most." : "Version B was deleted."}</p>
          <div className="flex flex-wrap gap-2">
            {test.otherId && open(test.otherId)}
            {canEdit && test.otherId && (
              <Button size="sm" loading={pending} disabled={!live} onClick={() => run(() => startTestAction(pageId))}>
                Start the test
              </Button>
            )}
            {canEdit && (
              <Button size="sm" variant="danger-ghost" disabled={pending} onClick={() => setDropping(true)}>
                {test.otherId ? "Delete version B" : "Clear"}
              </Button>
            )}
          </div>
          {!live && <p className="text-[12.5px] text-muted-foreground">Put this page live before you start.</p>}
        </div>
      )}
      {test?.startedAt && (
        <div className="space-y-4">
          <Result c={test} />
          <p className="leading-6">{said(test)}</p>
          <p className="text-[12.5px] text-muted-foreground">Running since {formatInTz(test.startedAt, tz, "MMM d")}. Changing either version now mixes up the numbers.</p>
          <div className="flex flex-wrap gap-2">
            {test.otherId && open(test.otherId)}
            {canEdit && (
              <>
                <Button size="sm" variant={best === "a" ? "primary" : "secondary"} onClick={() => setKeep("a")}>
                  Keep version A
                </Button>
                {test.otherId && (
                  <Button size="sm" variant={best === "b" ? "primary" : "secondary"} disabled={dirty} onClick={() => setKeep("b")}>
                    Keep version B
                  </Button>
                )}
              </>
            )}
          </div>
        </div>
      )}
      {past.length > 0 && (
        <section>
          <h3 className="mb-1 font-medium">Earlier tests</h3>
          <ul className="divide-y divide-border border-y border-border">
            {past.map((t) => (
              <li key={t.id} className="py-3">
                <p className="mb-1.5 text-[12.5px] text-muted-foreground">
                  Ended {formatInTz(t.endedAt, tz, "MMM d")}. Kept version {t.kept.toUpperCase()}.
                </p>
                <Result c={t} />
              </li>
            ))}
          </ul>
        </section>
      )}
      <Dialog open={!!keep} onOpenChange={(o) => !o && setKeep(null)}>
        <DialogContent size="sm" title={`Keep version ${keep === "b" ? "B" : "A"}?`} description={keep === "b" ? "The test ends and this page changes to version B for everyone. The words it has now are kept as a separate page that isn't live." : "The test ends and everyone sees this page again. Version B is kept as a separate page that isn't live."}>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setKeep(null)}>
              Cancel
            </Button>
            <Button loading={pending} onClick={() => end(keep!, `Kept version ${keep === "b" ? "B" : "A"}`)}>
              Keep version {keep === "b" ? "B" : "A"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={dropping} onOpenChange={setDropping}>
        <DialogContent size="sm" title="Delete version B?" description="Its changes are lost. This page stays as it is.">
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDropping(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={pending} onClick={() => end("a", "Version B deleted")}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function said(t: Counts) {
  const v = verdict({ views: t.viewsA, sent: t.sentA }, { views: t.viewsB, sent: t.sentB });
  if (v === "early") return `Too early to say. Wait for at least ${ENOUGH_VIEWS} visits on each version and 10 answers in all.`;
  if (v === "even") return "No clear winner yet. The difference could still be luck.";
  return `Version ${v.toUpperCase()} brings in more answers, and it's unlikely to be luck.`;
}

function Result({ c }: { c: Counts }) {
  const rows = [
    { side: "A", views: c.viewsA, sent: c.sentA },
    { side: "B", views: c.viewsB, sent: c.sentB },
  ];
  const best = verdict({ views: c.viewsA, sent: c.sentA }, { views: c.viewsB, sent: c.sentB });
  return (
    <table className="w-full tabular-nums">
      <thead>
        <tr className="text-[12.5px] text-muted-foreground">
          <th className="pb-1 text-left font-normal">Version</th>
          <th className="pb-1 text-right font-normal">Visits</th>
          <th className="pb-1 text-right font-normal">Filled in</th>
          <th className="pb-1 text-right font-normal">Rate</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((r) => (
          <tr key={r.side} className="border-t border-border">
            <td className="py-2">{r.side === "A" ? "A, this page" : "B"}</td>
            <td className="py-2 text-right">{r.views}</td>
            <td className="py-2 text-right">{r.sent}</td>
            <td className={cn("py-2 text-right", best === r.side.toLowerCase() && "font-semibold")}>{percent(r.views, r.sent)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
