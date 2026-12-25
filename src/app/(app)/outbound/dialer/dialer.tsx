"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertTriangle, ChevronDown, Clock, Globe, Mail, MapPin, PhoneCall, SkipForward } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/misc";
import { formatPhone } from "@/lib/phone";
import { OUTCOME_INFO, fillScript, firstNameOf, localTimeLabel, type Outcome } from "@/lib/outbound";
import { cn } from "@/lib/utils";
import { LogPanel } from "../log-panel";

export type QueueItem = {
  id: string; company: string; contactName: string | null; title: string | null; phone: string | null; email: string | null; website: string | null; points: string[]; /** Other people there with a number. */ others: { id: string; name: string; title: string | null; phone: string }[]; city: string | null;
  timezone: string | null; notes: string | null; attempts: number; lastOutcome: string | null; lastCalledAt: string | null; bucket: "callback" | "follow_up" | "fresh"; windowOpen: boolean; listId: string | null;
};
type Script = { id: string; kind: "opener" | "voicemail" | "objection" | "email"; title: string; body: string };

const BUCKET = { callback: { label: "Callback due", tone: "info" }, follow_up: { label: "Follow-up", tone: "warning" }, fresh: { label: "Never called", tone: "primary" } } as const;

export function Dialer({ items, lists, listId, scripts, tz, me, company, saved }: { /** Saved details, as fill-ins for the scripts. */ saved: Record<string, string>; items: QueueItem[]; lists: { id: string; name: string }[]; listId: string; scripts: Script[]; tz: string; me: string; company: string }) {
  const router = useRouter();
  const [queue, setQueue] = useState(items);
  const [stats, setStats] = useState({ dials: 0, connects: 0, meetings: 0 });
  const [tab, setTab] = useState<"opener" | "voicemail" | "objection">("opener");
  const [open, setOpen] = useState<string | null>(null);
  const cur = queue[0];
  const now = useMemo(() => new Date(), [cur?.id]);

  const advance = (outcome: Outcome | null) => {
    if (outcome) setStats((s) => ({ dials: s.dials + 1, connects: s.connects + (["callback", "meeting", "not_interested", "dnc"].includes(outcome) ? 1 : 0), meetings: s.meetings + (outcome === "meeting" ? 1 : 0) }));
    setQueue((q) => (outcome ? q.slice(1) : [...q.slice(1), q[0]]));
    setOpen(null);
    if (outcome && queue.length <= 1) router.refresh();
  };

  const listPicker = (
    <select
      aria-label="Call list"
      value={listId}
      onChange={(e) => router.replace(e.target.value ? `/outbound/dialer?list=${e.target.value}` : "/outbound/dialer")}
      className="h-9 rounded-md border border-border-strong bg-surface px-2.5 text-[13.5px] shadow-sm"
    >
      <option value="">All lists</option>
      {lists.map((l) => (
        <option key={l.id} value={l.id}>
          {l.name}
        </option>
      ))}
    </select>
  );

  if (!cur)
    return (
      <Card>
        <CardBody className="space-y-4">
          <div className="flex justify-end">{listPicker}</div>
          <EmptyState
            title={stats.dials ? "Queue finished" : "Nobody to call right now"}
            description={stats.dials ? `${stats.dials} dials, ${stats.connects} connects, ${stats.meetings} meetings this session. Nice work.` : "Prospects come back when a retry or callback is due. Import more, or pick another list."}
            action={
              <Link href="/outbound/prospects" className={buttonVariants({})}>
                Add prospects
              </Link>
            }
          />
        </CardBody>
      </Card>
    );

  const vars = { ...saved, first_name: firstNameOf(cur.contactName), company: cur.company, city: cur.city, my_name: me, my_company: company };
  const shown = scripts.filter((s) => s.kind === tab);
  const local = localTimeLabel(cur.timezone, now);
  const bucket = BUCKET[cur.bucket];

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2 text-[13px]">
        {listPicker}
        <span className="text-muted-foreground">{queue.length} in queue</span>
        <span className="ml-auto flex gap-3 tabular-nums text-muted-foreground" aria-label="This session">
          <span>{stats.dials} dials</span>
          <span>{stats.connects} connects</span>
          <span>{stats.meetings} meetings</span>
        </span>
      </div>
      <div className="grid gap-4 lg:grid-cols-[1.1fr_1.2fr_1fr]">
        <Card>
          <CardBody className="space-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={bucket.tone}>{bucket.label}</Badge>
              {cur.attempts > 0 && (
                <Badge>
                  Try {cur.attempts + 1}
                  {cur.lastOutcome ? ` · last: ${OUTCOME_INFO[cur.lastOutcome as Outcome]?.label ?? cur.lastOutcome}` : ""}
                </Badge>
              )}
            </div>
            <div>
              <h2 className="text-[20px] font-semibold leading-7">{cur.company}</h2>
              <p className="text-[14px] text-muted-foreground">{[cur.contactName, cur.title].filter(Boolean).join(", ") || "No decision-maker on file"}</p>
            </div>
            {cur.phone && (
              <a href={`tel:+1${cur.phone}`} className={cn(buttonVariants({ size: "lg" }), "w-full text-[17px]")} aria-label={`Call ${cur.company}`}>
                <PhoneCall /> {formatPhone(cur.phone)}
              </a>
            )}
            <div className={cn("flex items-center gap-2 rounded-md px-3 py-2 text-[13px]", cur.windowOpen ? "bg-success-soft text-success" : "bg-warning-soft text-[color:oklch(0.5_0.12_60)] dark:text-warning")}>
              {cur.windowOpen ? <Clock className="size-4" /> : <AlertTriangle className="size-4" />}
              <span>{local ? `${local} for them. ${cur.windowOpen ? "Good time to call." : "Outside office hours, try later."}` : "Their time zone isn't set."}</span>
            </div>
            <dl className="space-y-1.5 text-[13.5px]">
              {cur.city && (
                <div className="flex items-center gap-2 text-muted-foreground">
                  <MapPin className="size-4" /> {cur.city}
                </div>
              )}
              {cur.website && (
                <a href={/^https?:/.test(cur.website) ? cur.website : `https://${cur.website}`} target="_blank" rel="noreferrer" className="flex items-center gap-2 text-primary hover:underline">
                  <Globe className="size-4" /> {cur.website}
                </a>
              )}
              {cur.email && (
                <a href={`mailto:${cur.email}`} className="flex items-center gap-2 text-primary hover:underline">
                  <Mail className="size-4" /> {cur.email}
                </a>
              )}
            </dl>
            {cur.others.length > 0 && (
              <div className="text-[13px]">
                <p className="font-medium">Also there</p>
                <ul className="mt-1 space-y-1">
                  {cur.others.map((o) => (
                    <li key={o.id} className="flex items-baseline justify-between gap-3">
                      <span className="min-w-0 truncate text-muted-foreground">{[o.name, o.title].filter(Boolean).join(", ")}</span>
                      <a href={`tel:+1${o.phone}`} className="-my-1 shrink-0 py-2 tabular-nums text-primary hover:underline" aria-label={`Call ${o.name}`}>
                        {formatPhone(o.phone)}
                      </a>
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {cur.points.length > 0 && (
              <div className="text-[13px]">
                <p className="font-medium">From their website</p>
                <ul className="mt-1 list-disc space-y-0.5 pl-4 text-muted-foreground">
                  {cur.points.map((x) => (
                    <li key={x}>{x}</li>
                  ))}
                </ul>
              </div>
            )}
            {cur.notes && <p className="rounded-md bg-surface-2 p-2.5 text-[13px] text-muted-foreground">{cur.notes}</p>}
            <div className="flex gap-2">
              <Button variant="secondary" size="sm" onClick={() => advance(null)} disabled={queue.length < 2}>
                <SkipForward /> Skip
              </Button>
              <Link href={`/outbound/prospects/${cur.id}`} className={buttonVariants({ variant: "ghost", size: "sm" })}>
                Open record
              </Link>
            </div>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Script"
            actions={
              <div className="flex gap-1" role="tablist">
                {(["opener", "voicemail", "objection"] as const).map((k) => (
                  <Button key={k} role="tab" aria-selected={tab === k} size="sm" variant={tab === k ? "subtle" : "ghost"} onClick={() => setTab(k)}>
                    {k === "opener" ? "Opener" : k === "voicemail" ? "Voicemail" : "Objections"}
                  </Button>
                ))}
              </div>
            }
          />
          <CardBody className="space-y-2">
            {shown.length === 0 && (
              <p className="text-[13.5px] text-muted-foreground">
                Nothing here yet.{" "}
                <Link href="/outbound/scripts" className="text-primary hover:underline">
                  Write a script
                </Link>
                .
              </p>
            )}
            {tab === "objection"
              ? shown.map((s) => (
                  <div key={s.id} className="rounded-lg border border-border">
                    <button type="button" aria-expanded={open === s.id} onClick={() => setOpen(open === s.id ? null : s.id)} className="flex w-full items-center justify-between gap-2 px-3 py-2.5 text-left text-[13.5px] font-medium">
                      {fillScript(s.title, vars)}
                      <ChevronDown className={cn("size-4 shrink-0 transition-transform", open === s.id && "rotate-180")} />
                    </button>
                    {open === s.id && <p className="whitespace-pre-wrap border-t border-border px-3 py-2.5 text-[14px] leading-6">{fillScript(s.body, vars)}</p>}
                  </div>
                ))
              : shown.map((s) => (
                  <div key={s.id}>
                    {shown.length > 1 && <p className="mb-1 text-[12.5px] font-medium text-muted-foreground">{s.title}</p>}
                    <p className="whitespace-pre-wrap text-[15px] leading-7">{fillScript(s.body, vars)}</p>
                  </div>
                ))}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="How did it go?" />
          <CardBody>
            <LogPanel key={cur.id} prospectId={cur.id} tz={cur.timezone ?? tz} onLogged={advance} />
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
