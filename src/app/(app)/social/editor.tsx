"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { CircleAlert, Info, Sparkles } from "lucide-react";
import { toast } from "sonner";
import { Button, buttonVariants } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Field } from "@/components/ui/field";
import { Input, Select, Textarea } from "@/components/ui/input";
import { PageHeader } from "@/components/ui/misc";
import { Switch } from "@/components/ui/switch";
import { BODY_MAX, captionFor, lengthOn, namesOf, network, notesFor, REPEATS, wordsFor, type LinkKind, type Network, type Versions } from "@/lib/social";
import { pictureSrc } from "@/lib/social-picture";
import { cn } from "@/lib/utils";
import { useRun } from "@/lib/use-run";
import { draftPostAction, savePostAction } from "./actions";
import { NetPicker, NetTile } from "./net";
import { Pictures } from "./pictures";

export type Draft = { body: string; versions: Versions; networks: Network[]; pictures: string[]; linkKind: LinkKind; link: string; at: string; auto: boolean; repeatWeeks: number };
type Props = {
  id: string | null;
  start: Draft;
  /** What the picture should be, for a ready-made post. */
  pictureHint: string | null;
  posted: Network[];
  hook: { service: string; networks: Network[] } | null;
  canAuto: boolean;
  ai: boolean;
  service: boolean;
  jobs: boolean;
  /** The counted quote form address by network, where it exists. */
  quoteLinks: Partial<Record<Network, string>>;
  quoteSample: string;
  business: string;
  now: string;
};

export function PostEditor({ id, start, pictureHint, posted, hook, canAuto, ai, service, jobs, quoteLinks, quoteSample, business, now }: Props) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [v, setV] = useState(start);
  const [planned, setPlanned] = useState(!!start.at);
  const [shown, setShown] = useState<Network | null>(null);
  const [saved, setSaved] = useState(false);
  const [asking, setAsking] = useState(false);
  const set = (p: Partial<Draft>) => setV((x) => ({ ...x, ...p }));
  const dirty = !saved && JSON.stringify(v) !== JSON.stringify(start);
  const tab = shown && v.networks.includes(shown) ? shown : (v.networks[0] ?? null);
  const linkOn = (n: Network) => (v.linkKind === "own" ? v.link || null : v.linkKind === "quote" ? (quoteLinks[n] ?? quoteSample) : null);
  const captions = Object.fromEntries(v.networks.map((n) => [n, captionFor(v, n, linkOn(n))])) as Record<Network, string>;
  const notes = (n: Network) => notesFor(n, captions[n], v.pictures.length, linkOn(n));
  const bySelf = hook ? v.networks.filter((n) => hook.networks.includes(n)) : [];
  const byHand = v.networks.filter((n) => !bySelf.includes(n));
  const own = tab !== null && v.versions[tab] !== undefined;

  useEffect(() => {
    if (!dirty) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [dirty]);

  const save = () =>
    run(
      () => savePostAction({ id: id ?? undefined, ...v, at: planned ? v.at : "", auto: planned && v.auto && bySelf.length > 0 }),
      (r) => {
        setSaved(true);
        const pid = (r.data as { id: string }).id;
        router.push(planned || id ? `/social/${pid}` : "/social");
      },
    );

  return (
    <>
      <PageHeader title={id ? "Edit post" : "New post"} />
      <div className="grid items-start gap-6 pb-6 lg:grid-cols-[minmax(0,1fr)_minmax(320px,400px)]">
        <div className="min-w-0 space-y-7">
          <section aria-labelledby="s-where">
            <h2 id="s-where" className="mb-2 text-[14px] font-semibold">
              Where
            </h2>
            <NetPicker value={v.networks} onChange={(networks) => set({ networks })} locked={posted} />
          </section>

          <section>
            <div className="mb-2 flex min-h-8 items-center justify-between gap-3">
              <label htmlFor="words" className="text-[14px] font-semibold">
                Words
              </label>
              {ai && (
                <Button size="sm" variant="ghost" onClick={() => setAsking(true)}>
                  <Sparkles /> Draft it for me
                </Button>
              )}
            </div>
            <Textarea id="words" rows={9} maxLength={BODY_MAX} value={v.body} onChange={(e) => set({ body: e.target.value })} placeholder="What happened, for whom, and what you'd like people to do." className="min-h-44 text-[14.5px] leading-6" />
          </section>

          <section aria-labelledby="s-pics">
            <h2 id="s-pics" className="mb-2 text-[14px] font-semibold">
              Pictures
            </h2>
            {pictureHint && !v.pictures.length && <p className="mb-2 text-[13px] text-muted-foreground">What works here: {pictureHint[0].toLowerCase() + pictureHint.slice(1)}.</p>}
            <Pictures value={v.pictures} onChange={(f) => setV((x) => ({ ...x, pictures: f(x.pictures) }))} jobs={jobs} />
          </section>

          <section className="max-w-md space-y-3">
            <Field label="Link">
              <Select value={v.linkKind} onChange={(e) => set({ linkKind: e.target.value as LinkKind })}>
                <option value="none">No link</option>
                {(service || v.linkKind === "quote") && <option value="quote">Our quote form</option>}
                <option value="own">Another address</option>
              </Select>
            </Field>
            {v.linkKind === "own" && (
              <Field label="Address">
                <Input type="url" value={v.link} onChange={(e) => set({ link: e.target.value })} placeholder="https://" />
              </Field>
            )}
            {v.linkKind === "quote" && <p className="text-[12.5px] text-muted-foreground">Each network gets its own short link, so you can see which one brings people in.</p>}
          </section>

          <section aria-labelledby="s-when" className="max-w-md space-y-3">
            <h2 id="s-when" className="text-[14px] font-semibold">
              When
            </h2>
            <label className="flex min-h-9 items-center gap-2.5 text-[13.5px]">
              <input type="radio" name="when" className="size-4 accent-[var(--primary)]" checked={!planned} onChange={() => setPlanned(false)} /> Not yet, keep it as an idea
            </label>
            <label className="flex min-h-9 items-center gap-2.5 text-[13.5px]">
              <input
                type="radio"
                name="when"
                className="size-4 accent-[var(--primary)]"
                checked={planned}
                onChange={() => {
                  setPlanned(true);
                  if (!v.at) set({ at: now });
                }}
              />{" "}
              On a day
            </label>
            {planned && (
              <div className="space-y-4 pl-6">
                <div className="grid gap-3 sm:grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)]">
                  <Field label="Day and time">
                    <Input type="datetime-local" value={v.at} onChange={(e) => set({ at: e.target.value })} />
                  </Field>
                  <Field label="Repeat">
                    <Select value={v.repeatWeeks} onChange={(e) => set({ repeatWeeks: Number(e.target.value) })}>
                      {REPEATS.map((r) => (
                        <option key={r.weeks} value={r.weeks}>
                          {r.label}
                        </option>
                      ))}
                    </Select>
                  </Field>
                </div>
                {hook && (canAuto || v.auto) && bySelf.length > 0 && (
                  <label className="flex items-start justify-between gap-4">
                    <span>
                      <span className="block text-[13.5px] font-medium">Post it by itself</span>
                      <span className="block text-[12.5px] text-muted-foreground">
                        {hook.service} puts it on {namesOf(bySelf)}.{byHand.length ? ` You get a reminder for ${namesOf(byHand)}.` : ""}
                      </span>
                    </span>
                    <Switch checked={v.auto} disabled={!canAuto} onCheckedChange={(auto) => set({ auto })} aria-label="Post it by itself" />
                  </label>
                )}
                {!(v.auto && bySelf.length) && <p className="text-[12.5px] text-muted-foreground">You get a reminder at that time, with everything ready to paste. Nothing goes up on its own.</p>}
              </div>
            )}
          </section>
        </div>

        <aside aria-label="How it looks" className="min-w-0 lg:sticky lg:top-20">
          <h2 className="mb-2 flex min-h-8 items-center text-[14px] font-semibold">How it looks</h2>
          {tab === null ? (
            <p className="border-t border-border pt-3 text-[13px] text-muted-foreground">Pick where it goes to see it here.</p>
          ) : (
            <>
              <div className="mb-3 flex flex-wrap gap-1.5" role="tablist" aria-label="Network">
                {v.networks.map((n) => {
                  const stop = notes(n).some((x) => x.stop);
                  return (
                    <button key={n} type="button" role="tab" aria-selected={n === tab} onClick={() => setShown(n)} className={cn("relative grid size-10 place-items-center rounded-md border", n === tab ? "border-primary bg-primary-soft" : "border-transparent hover:bg-surface-2")}>
                      <NetTile n={n} size={22} />
                      {stop && <span className="absolute right-1 top-1 size-2 rounded-full bg-danger" aria-label="Something to sort out" />}
                    </button>
                  );
                })}
              </div>
              <Card>
                <CardBody className="p-0">
                  <p className="flex items-center gap-2 px-4 pb-2 pt-3 text-[13.5px] font-semibold">
                    <NetTile n={tab} /> {business}
                  </p>
                  {own ? (
                    <div className="px-4 pb-3">
                      <Textarea aria-label={`Words for ${network(tab).name}`} rows={6} maxLength={BODY_MAX} value={v.versions[tab]} onChange={(e) => set({ versions: { ...v.versions, [tab]: e.target.value } })} />
                    </div>
                  ) : (
                    <p className="max-h-72 overflow-y-auto whitespace-pre-wrap break-words px-4 pb-3 text-[14px] leading-6">{captions[tab] || <span className="text-muted-foreground">Your words show up here.</span>}</p>
                  )}
                  {v.pictures.length > 0 && (
                    <div className={cn("grid gap-0.5", v.pictures.length > 1 && "grid-cols-2")}>
                      {v.pictures.slice(0, 4).map((p, i) => (
                        <span key={p} className="relative block">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img src={pictureSrc(p)} alt="" className={cn("w-full", v.pictures.length > 1 ? "aspect-square object-cover" : "max-h-[30rem] bg-surface-2 object-contain")} />
                          {i === 3 && v.pictures.length > 4 && <span className="absolute inset-0 grid place-items-center bg-black/55 text-[18px] font-semibold text-white">+{v.pictures.length - 4}</span>}
                        </span>
                      ))}
                    </div>
                  )}
                </CardBody>
              </Card>
              <div className="mt-2 flex min-h-8 items-center justify-between gap-3">
                <Button
                  size="sm"
                  variant="ghost"
                  className="-ml-2.5"
                  onClick={() => {
                    const versions = { ...v.versions };
                    if (own) delete versions[tab];
                    else versions[tab] = wordsFor(v, tab);
                    set({ versions });
                  }}
                >
                  {own ? "Use the same words as the rest" : `Change the words for ${tab === "google" ? "Google" : network(tab).name} only`}
                </Button>
                <span className={cn("shrink-0 text-[12.5px] tabular text-muted-foreground", lengthOn(tab, captions[tab]) > network(tab).max && "font-medium text-danger")}>
                  {lengthOn(tab, captions[tab]).toLocaleString("en-CA")} / {network(tab).max.toLocaleString("en-CA")}
                </span>
              </div>
              <Notes notes={notes(tab)} />
            </>
          )}
        </aside>
      </div>

      <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border bg-background py-3 lg:sticky lg:bottom-0 lg:z-10">
        <Link href={id ? `/social/${id}` : "/social"} className={buttonVariants({ variant: "ghost" })}>
          Cancel
        </Link>
        <Button loading={pending} disabled={planned && (!v.at || !v.networks.length)} onClick={save}>
          {planned ? (id && start.at ? "Save" : "Plan it") : "Save idea"}
        </Button>
      </div>

      {asking && (
        <AskDraft
          onClose={() => setAsking(false)}
          onText={(t) => {
            const was = v.body;
            set({ body: t });
            setAsking(false);
            if (was.trim()) toast("Your words were replaced", { action: { label: "Undo", onClick: () => set({ body: was }) } });
          }}
        />
      )}
    </>
  );
}

export function Notes({ notes }: { notes: { stop: boolean; text: string }[] }) {
  if (!notes.length) return null;
  return (
    <ul className="mt-1 space-y-1.5">
      {notes.map((n) => (
        <li key={n.text} className={cn("flex items-start gap-2 text-[13px]", n.stop ? "text-danger" : "text-muted-foreground")}>
          {n.stop ? <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden /> : <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden />}
          {n.text}
        </li>
      ))}
    </ul>
  );
}

function AskDraft({ onClose, onText }: { onClose: () => void; onText: (t: string) => void }) {
  const [about, setAbout] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const r = await draftPostAction(about);
    setBusy(false);
    if (r.ok) onText((r.data as { text: string }).text);
    else toast.error(r.message ?? "That didn't work. Try again.");
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Draft it for me" description="Say what happened in a line or two. You get a draft to edit, and nothing is posted.">
        <DialogBody>
          <Field label="What's it about?">
            <Textarea rows={4} maxLength={1000} value={about} onChange={(e) => setAbout(e.target.value)} placeholder="Washed a two-storey house in Stratford, green algae on the north side, took the morning, owner is selling in spring" />
          </Field>
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={about.trim().length < 5} onClick={() => void go()}>
            Write a draft
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
