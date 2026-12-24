"use client";
import { useState, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Check, Copy, Download, Globe, MessageSquare, PenLine, QrCode, Send, Settings2, Star } from "lucide-react";
import { toast } from "sonner";
import { CustomerPicker, type CustomerOption } from "@/components/crm/customer-picker";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Alert, EmptyState, PageHeader } from "@/components/ui/misc";
import { Checkbox, Switch } from "@/components/ui/switch";
import { formatInTz } from "@/lib/dates";
import { RATING_WORDS, isGood } from "@/lib/reviews";
import { cn } from "@/lib/utils";
import { useRun } from "@/lib/use-run";
import { draftReviewReplyAction } from "../ai-actions";
import { CopyField } from "../settings/quote-form/copy-field";
import { askAction, handledAction, replyAction, saveReviewSettingsAction, saveWallAction, showWordsAction } from "./actions";

type Row = { id: string; who: string; customerId: string | null; jobId: string | null; jobNumber: number | null; rating: number | null; comment: string | null; wantsContact: boolean; contact: string | null; wentToGoogle: boolean; at: string; handledAt: string | null; handledBy: string | null; /** What they wrote for the website. */ words: { quote: string; name: string; at: string; shown: boolean } | null };
type Show = "all" | "low" | "waiting" | "words";
type Wall = { on: boolean; dark: boolean };
type Props = {
  show: Show;
  tz: string;
  link: string;
  qr: string;
  settings: { googleReviewUrl: string; starsFirst: boolean };
  wall: Wall;
  wallCode: string;
  wallLink: string;
  summary: { total: number; average: number | null; goodShare: number | null; by: { star: number; count: number }[] };
  sent: { asked: number; answered: number; google: number; open: number; words: number };
  rows: Row[];
  /** Free AI is connected, so it can write the first draft. */
  ai: boolean;
  canText: boolean;
  canSend: boolean;
  canManage: boolean;
  canSet: boolean;
};

export function StarRow({ rating, size = "size-4" }: { rating: number; size?: string }) {
  return (
    <span role="img" aria-label={`${rating} out of 5 stars`} className="inline-flex">
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} strokeWidth={1.5} className={cn(size, n <= rating ? "fill-[#f5a524] text-[#d98a0b]" : "text-border-strong")} />
      ))}
    </span>
  );
}

export function ReviewsView({ show, tz, link, qr, settings, wall, wallCode, wallLink, summary, sent, rows, ai, canText, canSend, canManage, canSet }: Props) {
  const { pending, run } = useRun();
  const [open, setOpen] = useState<"ask" | "share" | "wall" | "settings" | null>(null);
  const [replying, setReplying] = useState<Row | null>(null);
  const max = Math.max(1, ...summary.by.map((b) => b.count));
  const tabs: { key: Show; label: string }[] = [
    { key: "all", label: "All ratings" },
    { key: "low", label: sent.open ? `Needs a call (${sent.open})` : "Needs a call" },
    { key: "waiting", label: "No answer yet" },
    ...(wall.on || show === "words" ? [{ key: "words" as const, label: sent.words ? `For your website (${sent.words})` : "For your website" }] : []),
  ];
  return (
    <>
      <PageHeader
        title="Reviews"
        description="Customers tap a star. Happy ones are sent to Google, and the rest tell you what went wrong."
        actions={
          <>
            {canSend && (
              <Button onClick={() => setOpen("ask")}>
                <Send /> Ask a customer
              </Button>
            )}
            <Button variant="secondary" onClick={() => setOpen("share")}>
              <QrCode /> Link and QR code
            </Button>
            <Button variant="secondary" onClick={() => setOpen("wall")}>
              <Globe /> On your website
            </Button>
            {canSet && (
              <Button variant="ghost" onClick={() => setOpen("settings")}>
                <Settings2 /> Settings
              </Button>
            )}
          </>
        }
      />
      {!settings.googleReviewUrl && (
        <Alert tone="warning" className="mb-4" title="Add your Google review link">
          Without it, happy customers can rate you but have nowhere to post it.{" "}
          {canSet && (
            <button type="button" className="underline" onClick={() => setOpen("settings")}>
              Add the link
            </button>
          )}
        </Alert>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[18rem_1fr]">
        <Card>
          <CardBody>
            {summary.average === null ? (
              <p className="text-[13.5px] text-muted-foreground">Your average shows here after the first rating.</p>
            ) : (
              <>
                <p className="flex items-center gap-3">
                  <span className="text-[34px] font-semibold leading-none tabular-nums">{summary.average.toFixed(1)}</span>
                  <span>
                    <StarRow rating={Math.round(summary.average)} />
                    <span className="block text-[12.5px] text-muted-foreground">
                      {summary.total} {summary.total === 1 ? "rating" : "ratings"}
                    </span>
                  </span>
                </p>
                <dl className="mt-5 space-y-1.5">
                  {[...summary.by].reverse().map((b) => (
                    <div key={b.star} className="grid grid-cols-[3.25rem_1fr_1.75rem] items-center gap-2 text-[13px]">
                      <dt>
                        {b.star} {b.star === 1 ? "star" : "stars"}
                      </dt>
                      <dd aria-hidden className="h-1.5 rounded-full bg-surface-2">
                        <span className={cn("block h-full rounded-full", isGood(b.star) ? "bg-primary" : "bg-warning")} style={{ width: `${(b.count / max) * 100}%` }} />
                      </dd>
                      <dd className="text-right tabular-nums text-muted-foreground">{b.count}</dd>
                    </div>
                  ))}
                </dl>
              </>
            )}
            <p className="mt-5 border-t border-border pt-4 text-[13px] text-muted-foreground">
              {sent.asked ? `${sent.answered} of ${sent.asked} people asked have answered. ` : "Nobody has been asked yet. "}
              {sent.google > 0 && `${sent.google} went on to Google.`}
            </p>
            <Link href="/automations" className="mt-2 inline-block text-[13px] text-primary hover:underline">
              Ask automatically after each job
            </Link>
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title={
              <nav aria-label="Which ratings" className="flex flex-wrap gap-1">
                {tabs.map((t) => (
                  <Link key={t.key} href={t.key === "all" ? "/reviews" : `/reviews?show=${t.key}`} aria-current={show === t.key ? "page" : undefined} className={buttonVariants({ size: "sm", variant: show === t.key ? "subtle" : "ghost" })}>
                    {t.label}
                  </Link>
                ))}
              </nav>
            }
          />
          {rows.length === 0 ? (
            <EmptyState title={show === "low" ? "Nobody to call" : show === "waiting" ? "Nobody is waiting" : show === "words" ? "Nobody has written anything yet" : "No ratings yet"} description={show === "low" ? "Ratings below 4 stars land here until you've sorted them out." : show === "waiting" ? "People you've asked who haven't tapped a star yet show here." : show === "words" ? "After 4 or 5 stars, customers can write a few words for your website. You pick which ones show." : "Ask a customer, or print the QR code and hand it over after a job."} />
          ) : (
            <ul className="divide-y divide-border">
              {rows.map((r) => {
                const low = r.rating !== null && !isGood(r.rating);
                return (
                  <li key={r.id} className="flex flex-wrap items-start gap-x-4 gap-y-2 px-5 py-4">
                    <div className="min-w-0 flex-1 basis-64">
                      <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[14px]">
                        {r.customerId ? (
                          <Link href={`/customers/${r.customerId}`} className="font-medium hover:underline">
                            {r.who}
                          </Link>
                        ) : (
                          <span className="font-medium">{r.who}</span>
                        )}
                        {r.rating !== null ? <StarRow rating={r.rating} /> : <span className="text-[13px] text-muted-foreground">Asked, no answer yet</span>}
                        {low && !r.handledAt && r.wantsContact && <Badge tone="danger">Wants a call</Badge>}
                        {r.wentToGoogle && <Badge tone="success">Went to Google</Badge>}
                      </p>
                      <p className="text-[12.5px] text-muted-foreground">
                        {formatInTz(r.at, tz, "MMM d, h:mm a")}
                        {r.jobNumber && (
                          <>
                            , <Link href={`/jobs/${r.jobId}`} className="hover:underline">{`job #${r.jobNumber}`}</Link>
                          </>
                        )}
                      </p>
                      {r.comment ? <p className="mt-1.5 max-w-prose whitespace-pre-wrap break-words text-[14px]">{r.comment}</p> : low && <p className="mt-1.5 text-[13px] text-muted-foreground">{RATING_WORDS[r.rating!]}. No note left.</p>}
                      {r.words && (
                        <div className="mt-2 max-w-prose border-l-2 border-border pl-3">
                          <p className="whitespace-pre-wrap break-words text-[14px]">{r.words.quote}</p>
                          <p className="mt-0.5 text-[12.5px] text-muted-foreground">{r.words.name}, who said you can show this</p>
                        </div>
                      )}
                      {r.contact && <p className="mt-1 text-[13px]">Reach them at {r.contact}</p>}
                      {r.handledAt && <p className="mt-1 text-[12.5px] text-muted-foreground">Sorted {formatInTz(r.handledAt, tz, "MMM d")}{r.handledBy ? ` by ${r.handledBy}` : ""}</p>}
                    </div>
                    {r.words && (canManage || r.words.shown) && (
                      <label className="flex items-center gap-2 text-[13px]">
                        <Switch checked={r.words.shown} disabled={pending || !canManage} onCheckedChange={(show) => run(() => showWordsAction({ id: r.id, show, quoteAt: r.words!.at }))} aria-label={`Show what ${r.words.name} wrote on your website`} /> On your website
                      </label>
                    )}
                    {low && !r.handledAt && r.customerId && canText && (
                      <Button size="sm" variant="secondary" onClick={() => setReplying(r)}>
                        <MessageSquare /> Text back
                      </Button>
                    )}
                    {low && canManage && (
                      <Button size="sm" variant={r.handledAt ? "ghost" : "secondary"} disabled={pending} onClick={() => run(() => handledAction(r.id, !r.handledAt))}>
                        {r.handledAt ? "Reopen" : <><Check /> Sorted</>}
                      </Button>
                    )}
                  </li>
                );
              })}
            </ul>
          )}
        </Card>
      </div>
      {replying && <ReplyDialog row={replying} ai={ai} onClose={() => setReplying(null)} />}
      {open === "ask" && <AskDialog onClose={() => setOpen(null)} />}
      {open === "share" && <ShareDialog link={link} qr={qr} onClose={() => setOpen(null)} />}
      {open === "wall" && <WallDialog initial={wall} code={wallCode} link={wallLink} canSet={canSet} onClose={() => setOpen(null)} />}
      {open === "settings" && <SettingsDialog initial={settings} onClose={() => setOpen(null)} />}
    </>
  );
}

function ReplyDialog({ row, ai, onClose }: { row: Row; ai: boolean; onClose: () => void }) {
  const { pending, run } = useRun();
  const [body, setBody] = useState("");
  const [drafting, startDraft] = useTransition();
  const draft = () =>
    startDraft(async () => {
      const r = await draftReviewReplyAction(row.id);
      if (r.ok) setBody((r.data as { text: string }).text);
      else toast.error(r.message ?? "Couldn't write a draft.");
    });
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title={`Text ${row.who}`} description={row.comment ? `They said: ${row.comment}` : undefined}>
        <DialogBody>
          <Field label="Message" htmlFor="rr-body" required>
            <Textarea id="rr-body" rows={5} value={body} onChange={(e) => setBody(e.target.value)} maxLength={1600} />
          </Field>
          {ai && (
            <Button size="sm" variant="secondary" loading={drafting} onClick={draft}>
              <PenLine /> Draft with AI
            </Button>
          )}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} disabled={!body.trim() || drafting} onClick={() => run(() => replyAction(row.id, body), onClose)}>
            Send text
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function AskDialog({ onClose }: { onClose: () => void }) {
  const { pending, run } = useRun();
  const [who, setWho] = useState<CustomerOption | null>(null);
  const [channel, setChannel] = useState<"sms" | "email">("sms");
  const [again, setAgain] = useState(false);
  const missing = who && (channel === "sms" ? !who.phone : !who.email);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Ask for a review" description="They get a private link to rate you.">
        <DialogBody>
          <Field label="Customer" htmlFor="ask-who" required>
            <CustomerPicker value={who} onChange={setWho} />
          </Field>
          <fieldset>
            <legend className="mb-1.5 text-[13px] font-medium">Send it by</legend>
            <div className="flex gap-2">
              {(["sms", "email"] as const).map((c) => (
                <Button key={c} size="sm" variant={channel === c ? "subtle" : "secondary"} aria-pressed={channel === c} onClick={() => setChannel(c)}>
                  {c === "sms" ? "Text" : "Email"}
                </Button>
              ))}
            </div>
            {missing && <p className="mt-2 text-[13px] text-danger">{`They have no ${channel === "sms" ? "mobile number" : "email address"} saved.`}</p>}
          </fieldset>
          <label className="flex items-center gap-2 text-[13.5px]">
            <Checkbox checked={again} onCheckedChange={(c) => setAgain(c === true)} /> Ask even if they were asked in the last 6 months
          </label>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={pending} disabled={!who || !!missing} onClick={() => run(() => askAction({ customerId: who!.id, channel, again }), onClose)}>
            Send request
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function ShareDialog({ link, qr, onClose }: { link: string; qr: string; onClose: () => void }) {
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Link and QR code" description="Anyone can use this one. Print it on a card, or put the link in your email signature.">
        <DialogBody>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={qr} alt="QR code for your rating page" className="mx-auto size-52 rounded-lg border border-border" />
          <div className="flex gap-2">
            <Input readOnly aria-label="Your rating link" value={link} onFocus={(e) => e.target.select()} />
            <Button variant="secondary" onClick={() => navigator.clipboard.writeText(link).then(() => toast.success("Link copied"), () => toast.error("Couldn't copy. Select the link and copy it."))}>
              <Copy /> Copy
            </Button>
          </div>
        </DialogBody>
        <DialogFooter>
          <a href={qr} download="rate-us-qr.png" className={buttonVariants({ variant: "secondary" })}>
            <Download /> Download QR code
          </a>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function WallDialog({ initial, code, link, canSet, onClose }: { initial: Wall; code: string; link: string; canSet: boolean; onClose: () => void }) {
  const { pending, run } = useRun();
  const [v, setV] = useState(initial);
  const save = (next: Wall) => {
    const was = v;
    setV(next);
    run(async () => {
      const r = await saveWallAction(next);
      if (!r.ok) setV(was);
      return r;
    });
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Reviews on your website" description="Customers who give 4 or 5 stars can write a few words for your website. You pick which ones show.">
        <DialogBody>
          <label className="flex items-start justify-between gap-4 text-[13.5px]">
            <span>
              <span className="font-medium">Show reviews on my website</span>
              <span className="block text-[12.5px] text-muted-foreground">Your average of every rating always shows next to them, so visitors get an honest picture.</span>
            </span>
            <Switch checked={v.on} disabled={!canSet || pending} onCheckedChange={(on) => save({ ...v, on })} aria-label="Show reviews on my website" />
          </label>
          {v.on && (
            <>
              <label className="flex items-center justify-between gap-4 text-[13.5px]">
                <span className="font-medium">My website has a dark background</span>
                <Switch checked={v.dark} disabled={!canSet || pending} onCheckedChange={(dark) => save({ ...v, dark })} aria-label="My website has a dark background" />
              </label>
              <CopyField label="Code for your website" value={code} multiline />
              <p className="text-[12.5px] leading-5 text-muted-foreground">Paste it where the reviews should be, in your site builder&apos;s custom code box. Reviews you pick later show up by themselves.</p>
              <CopyField label="Or share a link to them" value={link} openable />
            </>
          )}
        </DialogBody>
      </DialogContent>
    </Dialog>
  );
}

function SettingsDialog({ initial, onClose }: { initial: Props["settings"]; onClose: () => void }) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [v, setV] = useState(initial);
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Review settings">
        <form onSubmit={(e) => { e.preventDefault(); run(() => saveReviewSettingsAction(v), () => { onClose(); router.refresh(); }); }}>
          <DialogBody>
            <Field label="Google review link" htmlFor="rs-url" hint="In your Google Business Profile, choose Ask for reviews and copy the link.">
              <Input id="rs-url" type="url" value={v.googleReviewUrl} onChange={(e) => setV({ ...v, googleReviewUrl: e.target.value })} placeholder="https://g.page/r/…/review" />
            </Field>
            <label className="flex items-start justify-between gap-4 text-[13.5px]">
              <span>
                <span className="font-medium">Ask for stars first</span>
                <span className="block text-[12.5px] text-muted-foreground">Below 4 stars, they&apos;re asked what went wrong and you get an alert. A small Google link stays on the page for everyone, because Google bans asking only happy customers. Off sends everyone straight to Google.</span>
              </span>
              <Switch checked={v.starsFirst} onCheckedChange={(c) => setV({ ...v, starsFirst: c })} aria-label="Ask for stars first" />
            </label>
          </DialogBody>
          <DialogFooter>
            <Button type="button" variant="secondary" onClick={onClose}>
              Cancel
            </Button>
            <Button type="submit" loading={pending}>
              Save settings
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
