"use client";
import { useState } from "react";
import Link from "next/link";
import { Check, ChevronLeft, ChevronRight, Lightbulb, ListPlus, PencilLine, Plus, Repeat, Settings2, TriangleAlert, Zap } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { PageHeader } from "@/components/ui/misc";
import { Table, TBody, TD, TH, THead, TR } from "@/components/ui/table";
import { TimeAgo } from "@/components/ui/time-ago";
import { formatInTz } from "@/lib/dates";
import { network, STARTERS, type Network } from "@/lib/social";
import { pictureSrc } from "@/lib/social-picture";
import { cn } from "@/lib/utils";
import { useRun } from "@/lib/use-run";
import { movePostAction } from "./actions";
import { NetTile } from "./net";
import { PlanSeveral } from "./plan-several";

export type BoardPost = { id: string; title: string; networks: Network[]; posted: Network[]; picture: string | null; at: string | null; day: string | null; auto: boolean; repeats: boolean; done: boolean; trouble: boolean; blanks: boolean };
type Props = {
  month: string;
  today: string;
  days: string[];
  tz: string;
  posts: BoardPost[];
  due: BoardPost[];
  ideas: BoardPost[];
  any: boolean;
  results: { network: Network; taps: number; leads: number; won: number }[];
  networks: Network[];
  service: boolean;
  canEdit: boolean;
};

const shift = (month: string, by: number) => {
  const [y, m] = month.split("-").map(Number);
  const d = new Date(Date.UTC(y, m - 1 + by, 1));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}`;
};
const monthName = (month: string) => new Date(`${month}-15T12:00:00Z`).toLocaleDateString("en-CA", { month: "long", year: "numeric", timeZone: "UTC" });
const dayName = (day: string) => new Date(`${day}T12:00:00Z`).toLocaleDateString("en-CA", { weekday: "long", month: "short", day: "numeric", timeZone: "UTC" });

const Tiles = ({ p, size = 16 }: { p: BoardPost; size?: number }) => (
  <span className="flex flex-wrap gap-1.5">
    {p.networks.map((n) => (
      <NetTile key={n} n={n} size={size} done={!p.done && p.posted.includes(n)} />
    ))}
  </span>
);

function Marks({ p }: { p: BoardPost }) {
  return (
    <>
      {p.done && <Check className="size-3.5 shrink-0 text-success" aria-label="Posted" />}
      {p.trouble && <TriangleAlert className="size-3 shrink-0 text-danger" aria-label="Didn't go out by itself" />}
      {p.blanks && !p.done && <PencilLine className="size-3 shrink-0 text-muted-foreground" aria-label="Has blanks to fill in" />}
      {p.auto && !p.done && !p.trouble && <Zap className="size-3 shrink-0 text-muted-foreground" aria-label="Goes out by itself" />}
      {p.repeats && <Repeat className="size-3 shrink-0 text-muted-foreground" aria-label="Repeats" />}
    </>
  );
}

export function Board({ month, today, days, tz, posts, due, ideas, any, results, networks, service, canEdit }: Props) {
  const { pending, run } = useRun();
  const [planning, setPlanning] = useState(false);
  const [over, setOver] = useState<string | null>(null);
  const time = (p: BoardPost) => formatInTz(p.at!, tz, "h:mma").toLowerCase().replace(":00", "");
  const drag = (p: BoardPost) => (canEdit && !p.done ? { draggable: true, onDragStart: (e: React.DragEvent) => e.dataTransfer.setData("text/post", p.id) } : {});
  const taps = results.some((r) => r.taps || r.leads);

  return (
    <>
      <PageHeader
        title="Social posts"
        description="Plan what goes on your pages. When it's time, you get a reminder with the words and pictures ready to post."
        actions={
          canEdit && (
            <>
              <Link href="/social/new" className={buttonVariants()}>
                <Plus /> New post
              </Link>
              <Button variant="secondary" onClick={() => setPlanning(true)}>
                <ListPlus /> Plan several
              </Button>
              <Link href="/social/settings" className={buttonVariants({ variant: "ghost" })}>
                <Settings2 /> Settings
              </Link>
            </>
          )
        }
      />

      {due.length > 0 && (
        <Card className="mb-5 border-primary/40">
          <CardHeader title="Ready to post" />
          <ul className="divide-y divide-border">
            {due.map((p) => (
              <li key={p.id} className="flex items-center gap-3 px-5 py-3">
                {p.picture && (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img src={pictureSrc(p.picture)} alt="" className="size-11 shrink-0 rounded-md object-cover" />
                )}
                <div className="min-w-0 flex-1">
                  <p className="truncate text-[14px] font-medium">{p.title}</p>
                  <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-muted-foreground">
                    <Tiles p={p} />
                    <TimeAgo date={p.at!} />
                    {p.trouble && <span className="font-medium text-danger">Didn&apos;t go out by itself</span>}
                    {p.blanks && <span>Has blanks to fill in</span>}
                  </div>
                </div>
                <Link href={`/social/${p.id}`} className={buttonVariants({ size: "sm" })} aria-label={`Post it: ${p.title}`}>
                  Post it
                </Link>
              </li>
            ))}
          </ul>
        </Card>
      )}

      {!any && canEdit ? (
        <section aria-labelledby="start">
          <h2 id="start" className="text-[16px] font-semibold">
            Start with a post that works for local businesses
          </h2>
          <p className="mb-4 mt-1 text-[13.5px] text-muted-foreground">Each one marks what to fill in. Pick one, or plan several at once.</p>
          <ul className="grid gap-x-8 gap-y-1 sm:grid-cols-2 lg:grid-cols-3">
            {STARTERS.map((s) => (
              <li key={s.key} className="border-t border-border">
                <Link href={`/social/new?start=${s.key}`} className="group block py-3">
                  <span className="block text-[14px] font-medium group-hover:text-primary group-hover:underline group-hover:underline-offset-4">{s.name}</span>
                  <span className="block text-[13px] text-muted-foreground">{s.about}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : (
        <div className="grid items-start gap-5 xl:grid-cols-[minmax(0,1fr)_280px]">
          <div className="min-w-0">
            <div className="mb-3 flex items-center gap-1.5">
              <h2 className="mr-auto text-[16px] font-semibold">{monthName(month)}</h2>
              {month !== today.slice(0, 7) && (
                <Link href="/social" className={buttonVariants({ variant: "ghost", size: "sm" })}>
                  This month
                </Link>
              )}
              <Link href={`/social?month=${shift(month, -1)}`} aria-label="Previous month" className={buttonVariants({ variant: "secondary", size: "icon" })}>
                <ChevronLeft />
              </Link>
              <Link href={`/social?month=${shift(month, 1)}`} aria-label="Next month" className={buttonVariants({ variant: "secondary", size: "icon" })}>
                <ChevronRight />
              </Link>
            </div>

            <Card className={cn("hidden overflow-hidden md:block", pending && "opacity-70")}>
              <div className="grid grid-cols-7 border-b border-border text-[12px] font-medium text-muted-foreground">
                {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => (
                  <div key={d} className="px-2 py-1.5">
                    {d}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 [&>*:nth-child(7n)]:border-r-0">
                {days.map((d) => {
                  const mine = posts.filter((p) => p.day === d);
                  const open = canEdit && d >= today;
                  return (
                    <div
                      key={d}
                      onDragOver={(e) => {
                        if (!open) return;
                        e.preventDefault();
                        setOver(d);
                      }}
                      onDragLeave={() => setOver((x) => (x === d ? null : x))}
                      onDrop={(e) => {
                        e.preventDefault();
                        setOver(null);
                        const id = e.dataTransfer.getData("text/post");
                        if (id && open) run(() => movePostAction(id, d));
                      }}
                      className={cn("group/day min-h-28 min-w-0 border-b border-r border-border p-1.5", d.slice(0, 7) !== month && "bg-surface-2/40", over === d && "bg-primary-soft")}
                    >
                      <div className="mb-1 flex h-6 items-center justify-between">
                        <span className={cn("grid h-5 min-w-5 place-items-center rounded-full px-1 text-[12px] tabular", d === today ? "bg-primary font-semibold text-primary-foreground" : d.slice(0, 7) === month ? "font-medium" : "text-subtle-foreground")}>{Number(d.slice(8))}</span>
                        {open && (
                          <Link href={`/social/new?day=${d}`} aria-label={`New post on ${dayName(d)}`} className="grid size-6 place-items-center rounded text-muted-foreground opacity-0 hover:bg-surface-2 hover:text-foreground focus-visible:opacity-100 group-hover/day:opacity-100">
                            <Plus className="size-3.5" />
                          </Link>
                        )}
                      </div>
                      <ul className="space-y-1">
                        {mine.map((p) => (
                          <li key={p.id} {...drag(p)}>
                            <Link href={`/social/${p.id}`} className={cn("block rounded-md border border-border bg-surface px-1.5 py-1 hover:border-border-strong", p.done && "bg-surface-2 text-muted-foreground")}>
                              <span className="flex items-center gap-1 text-[11px] tabular text-muted-foreground">
                                {time(p)} <Marks p={p} />
                              </span>
                              <span className="line-clamp-2 text-[12px] leading-4">{p.title}</span>
                              <span className="mt-1 block">
                                <Tiles p={p} size={14} />
                              </span>
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  );
                })}
              </div>
            </Card>

            <div className="md:hidden">
              {posts.filter((p) => p.day!.startsWith(month)).length === 0 && <p className="border-t border-border py-6 text-[13.5px] text-muted-foreground">Nothing planned in {monthName(month)}.</p>}
              {days
                .filter((d) => d.startsWith(month) && posts.some((p) => p.day === d))
                .map((d) => (
                  <section key={d} className="border-t border-border py-3">
                    <h3 className={cn("mb-1.5 text-[13px] font-medium", d === today ? "text-primary" : "text-muted-foreground")}>{d === today ? "Today" : dayName(d)}</h3>
                    <ul className="space-y-1">
                      {posts
                        .filter((p) => p.day === d)
                        .map((p) => (
                          <li key={p.id}>
                            <Link href={`/social/${p.id}`} className={cn("flex min-h-11 items-start gap-3 py-1", p.done && "text-muted-foreground")}>
                              <span className="w-14 shrink-0 text-[13px] tabular text-muted-foreground">{time(p)}</span>
                              <span className="min-w-0 flex-1">
                                <span className="block text-[14px]">{p.title}</span>
                                <span className="mt-1.5 flex items-center gap-2">
                                  <Tiles p={p} /> <Marks p={p} />
                                </span>
                              </span>
                            </Link>
                          </li>
                        ))}
                    </ul>
                  </section>
                ))}
            </div>
          </div>

          <aside aria-labelledby="ideas" className="min-w-0">
            <h2 id="ideas" className="mb-1 flex h-9 items-center gap-2 text-[16px] font-semibold">
              Ideas {ideas.length > 0 && <span className="text-[13px] font-normal tabular text-muted-foreground">{ideas.length}</span>}
            </h2>
            {ideas.length ? (
              <>
                <ul className="divide-y divide-border border-y border-border">
                  {ideas.map((p) => (
                    <li key={p.id} {...drag(p)} className={cn(canEdit && "xl:cursor-grab")}>
                      <Link href={`/social/${p.id}`} className="block py-2.5 hover:text-primary">
                        <span className="line-clamp-2 text-[13.5px]">{p.title}</span>
                        {p.networks.length > 0 && (
                          <span className="mt-1.5 block">
                            <Tiles p={p} />
                          </span>
                        )}
                      </Link>
                    </li>
                  ))}
                </ul>
                {canEdit && <p className="mt-2 hidden text-[12.5px] text-muted-foreground xl:block">Drag one onto a day to plan it.</p>}
              </>
            ) : (
              <p className="flex items-start gap-2 border-t border-border pt-3 text-[13px] text-muted-foreground">
                <Lightbulb className="mt-0.5 size-4 shrink-0" aria-hidden /> Save a post without a day and it waits here.
              </p>
            )}
          </aside>
        </div>
      )}

      {taps && (
        <Card className="mt-6">
          <CardHeader title="What your posts brought in" description="From posts that link to your quote form, since you started." />
          <CardBody className="px-0 pb-0 pt-0">
            <Table>
              <THead>
                <TR>
                  <TH>Network</TH>
                  <TH className="text-right">Link taps</TH>
                  <TH className="text-right">Quote requests</TH>
                  <TH className="text-right">Customers</TH>
                </TR>
              </THead>
              <TBody>
                {results.map((r) => (
                  <TR key={r.network}>
                    <TD>
                      <span className="flex items-center gap-2">
                        <NetTile n={r.network} /> <span aria-hidden>{network(r.network).name}</span>
                      </span>
                    </TD>
                    <TD className="text-right tabular">{r.taps}</TD>
                    <TD className="text-right tabular">{r.leads}</TD>
                    <TD className="text-right tabular">{r.won}</TD>
                  </TR>
                ))}
              </TBody>
            </Table>
          </CardBody>
        </Card>
      )}
      {planning && <PlanSeveral today={today} networks={networks} service={service} onClose={() => setPlanning(false)} />}
    </>
  );
}
