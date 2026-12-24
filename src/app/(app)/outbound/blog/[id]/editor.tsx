"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Bold, CalendarClock, Copy, ExternalLink, Heading, ImagePlus, Link2, List, ListOrdered, MoreHorizontal, PenLine, Quote, Trash2, Undo2 } from "lucide-react";
import { toast } from "sonner";
import { PostView, type BlogFace, type OrgFace } from "@/components/blog/view";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardBody } from "@/components/ui/card";
import { Dialog, DialogBody, DialogContent, DialogFooter } from "@/components/ui/dialog";
import { Dropdown, DropdownContent, DropdownItem, DropdownTrigger } from "@/components/ui/dropdown";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Alert, PageHeader } from "@/components/ui/misc";
import { MAX_BODY, PICTURE_WORDS, pictureLine, postProblem, postState, postSummary, readMinutes } from "@/lib/blog";
import { formatInTz } from "@/lib/dates";
import { toSmallImage } from "@/lib/small-image";
import { isoToLocalInput, localInputToIso } from "@/lib/tz-input";
import { useRun } from "@/lib/use-run";
import { addPageImageAction } from "../../pages/actions";
import { Picture } from "../../pages/[id]/blocks";
import { deletePostAction, draftPostAction, publishPostAction, savePostAction } from "../actions";

type Draft = { title: string; slug: string; summary: string; body: string; coverId: string; coverAlt: string; topic: string; author: string };
type Props = { id: string | null; publishedAt: string | null; views: number; base: string; tz: string; canEdit: boolean; ai: boolean; topics: string[]; blog: BlogFace; org: OrgFace; start: Draft };

export function PostEditor({ id, publishedAt, views, base, tz, canEdit, ai, topics, blog, org, start }: Props) {
  const router = useRouter();
  const { pending, run } = useRun();
  const [v, setV] = useState(start);
  const [saved, setSaved] = useState(id ? JSON.stringify(start) : "");
  const [when, setWhen] = useState<string | null>(null);
  const [asking, setAsking] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [now] = useState(() => new Date());
  const set = (p: Partial<Draft>) => setV((x) => ({ ...x, ...p }));
  const dirty = JSON.stringify(v) !== saved;
  const state = postState(publishedAt, now);
  const problem = postProblem(v);
  const link = `${base}/${v.slug}`;

  // A long post is easy to lose to a closed tab.
  useEffect(() => {
    if (!dirty || !canEdit) return;
    const stop = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", stop);
    return () => window.removeEventListener("beforeunload", stop);
  }, [dirty, canEdit]);

  /** Saves what's written, then does the next thing with it. */
  const save = (then?: (id: string) => void) =>
    run(
      () => savePostAction({ id: id ?? undefined, ...v }, !!then),
      (r) => {
        const d = r.data as { id: string; slug: string };
        const next = { ...v, slug: d.slug };
        setV(next);
        setSaved(JSON.stringify(next));
        if (then) then(d.id);
        else if (!id) router.replace(`/outbound/blog/${d.id}`);
      },
    );
  const publish = (at: string | null) => {
    const go = (pid: string) =>
      run(() => publishPostAction(pid, at), () => {
        setWhen(null);
        if (!id) router.replace(`/outbound/blog/${pid}`);
      });
    if (dirty || !id) save(go);
    else go(id);
  };

  return (
    <>
      <PageHeader
        title={v.title || "New post"}
        description={
          state === "live" ? (
            <>
              Out since {formatInTz(publishedAt!, tz, "MMMM d, yyyy")}, {views === 1 ? "1 visit" : `${views} visits`}.
            </>
          ) : state === "waiting" ? (
            `Goes out by itself on ${formatInTz(publishedAt!, tz, "EEEE, MMMM d 'at' h:mm a")}.`
          ) : (
            "A draft. Only your team can see it."
          )
        }
        actions={
          canEdit ? (
            <>
              <Button variant={state === "draft" ? "secondary" : "primary"} onClick={() => save()} loading={pending} disabled={!dirty || !v.title.trim()}>
                {dirty ? "Save" : "Saved"}
              </Button>
              {state === "draft" && (
                <Button onClick={() => setWhen("")} disabled={pending || !!problem}>
                  Publish
                </Button>
              )}
              {id && (
                <Dropdown>
                  <DropdownTrigger asChild>
                    <Button variant="ghost" size="icon" aria-label="More">
                      <MoreHorizontal />
                    </Button>
                  </DropdownTrigger>
                  <DropdownContent>
                    {state === "live" && (
                      <>
                        <DropdownItem onSelect={() => window.open(link, "_blank", "noopener")}>
                          <ExternalLink /> Open the post
                        </DropdownItem>
                        <DropdownItem onSelect={() => void navigator.clipboard.writeText(link).then(() => toast.success("Link copied"), () => toast.error("Couldn't copy. Open the post and copy its address."))}>
                          <Copy /> Copy link
                        </DropdownItem>
                      </>
                    )}
                    {state !== "draft" && (
                      <>
                        <DropdownItem onSelect={() => setWhen(isoToLocalInput(publishedAt, tz))}>
                          <CalendarClock /> Change the date
                        </DropdownItem>
                        <DropdownItem onSelect={() => publish(null)}>
                          <Undo2 /> Back to a draft
                        </DropdownItem>
                      </>
                    )}
                    <DropdownItem onSelect={() => setDeleting(true)}>
                      <Trash2 /> Delete
                    </DropdownItem>
                  </DropdownContent>
                </Dropdown>
              )}
            </>
          ) : (
            <Badge tone={state === "live" ? "success" : "neutral"}>{state === "live" ? "Out" : state === "waiting" ? "Planned" : "Draft"}</Badge>
          )
        }
      />
      {canEdit && problem && (v.title || v.body) && (
        <Alert tone="warning" title={state === "draft" ? "Before it can go out" : "Before you can save"} className="mb-4">
          {problem}.
        </Alert>
      )}
      <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)]">
        <Card>
          <CardBody>
            <fieldset disabled={!canEdit} className="min-w-0 space-y-5">
              <Field label="Title" htmlFor="po-title" required>
                <Input id="po-title" value={v.title} onChange={(e) => set({ title: e.target.value })} maxLength={160} placeholder="How many calls does a roofer miss in a week?" />
              </Field>
              <Body value={v.body} onChange={(body) => set({ body })} onAsk={ai ? () => setAsking(true) : undefined} />
              <div className="space-y-3">
                <Picture label="Main picture" value={v.coverId} onChange={(coverId) => set({ coverId })} />
                {v.coverId && (
                  <Field label="What's in the picture" htmlFor="po-alt" hint="Read aloud to people who can't see it.">
                    <Input id="po-alt" value={v.coverAlt} onChange={(e) => set({ coverAlt: e.target.value })} maxLength={200} />
                  </Field>
                )}
              </div>
              <Field label="Short version" htmlFor="po-sum" hint={v.summary ? "For the list, Google and shared links. Google cuts it off after about 160 letters." : `Left empty, it says: ${postSummary({ summary: null, body: v.body }, 110) || "the first words of the post."}`}>
                <Textarea id="po-sum" rows={2} value={v.summary} onChange={(e) => set({ summary: e.target.value })} maxLength={300} />
              </Field>
              <div className="grid gap-4 sm:grid-cols-2">
                <Field label="Topic" htmlFor="po-topic">
                  <Input id="po-topic" list="po-topics" value={v.topic} onChange={(e) => set({ topic: e.target.value })} maxLength={40} />
                  <datalist id="po-topics">
                    {topics.map((t) => (
                      <option key={t} value={t} />
                    ))}
                  </datalist>
                </Field>
                <Field label="Written by" htmlFor="po-author">
                  <Input id="po-author" value={v.author} onChange={(e) => set({ author: e.target.value })} maxLength={80} />
                </Field>
              </div>
              <Field label="Address" htmlFor="po-slug" hint={v.slug ? `${link.replace(/^https?:\/\//, "")}${state === "live" ? ". Old links keep working when you change it." : ""}` : "Made from the title when you save."}>
                <Input id="po-slug" value={v.slug} onChange={(e) => set({ slug: e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, "-") })} maxLength={48} />
              </Field>
            </fieldset>
          </CardBody>
        </Card>
        <div className="lg:sticky lg:top-20">
          <div className="max-h-[82dvh] overflow-auto rounded-lg border border-border" aria-label="The post as visitors see it" role="region" tabIndex={0}>
            <div inert>
              <PostView preview blog={blog} org={org} next={null} more={[]} post={{ title: v.title || "Your title", body: v.body, author: v.author || null, topic: v.topic || null, coverId: v.coverId || null, coverAlt: v.coverAlt, publishedAt: publishedAt ? new Date(publishedAt) : now, minutes: readMinutes(v.body) }} />
            </div>
          </div>
        </div>
      </div>

      <Dialog open={when !== null} onOpenChange={(o) => !o && setWhen(null)}>
        <DialogContent size="sm" title={state === "draft" ? "Publish this post" : "Change the date"} description="Leave the date empty to put it out right now.">
          <DialogBody>
            <Field label="Date and time" htmlFor="po-when" hint="A date ahead puts it out by itself then.">
              <Input id="po-when" type="datetime-local" value={when ?? ""} onChange={(e) => setWhen(e.target.value)} />
            </Field>
          </DialogBody>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setWhen(null)}>
              Cancel
            </Button>
            <Button loading={pending} onClick={() => publish(when ? localInputToIso(when, tz) : "now")}>
              {when && localInputToIso(when, tz)! > new Date().toISOString() ? "Plan it" : "Put it out"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={deleting} onOpenChange={setDeleting}>
        <DialogContent size="sm" title="Delete this post?" description={state === "live" ? "Links to it stop working, and it can't be brought back. To hide it for a while, make it a draft instead." : "It can't be brought back."}>
          <DialogFooter>
            <Button variant="secondary" onClick={() => setDeleting(false)}>
              Cancel
            </Button>
            <Button variant="danger" loading={pending} onClick={() => run(() => deletePostAction(id!), () => router.push("/outbound/blog"))}>
              Delete
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {asking && (
        <AskDraft
          title={v.title}
          replaces={!!v.body.trim()}
          onClose={() => setAsking(false)}
          onText={(body) => {
            const before = v.body;
            set({ body: body.slice(0, MAX_BODY) });
            setAsking(false);
            toast.success("Draft written. Check every fact before it goes out", before.trim() ? { action: { label: "Undo", onClick: () => set({ body: before }) } } : undefined);
          }}
        />
      )}
    </>
  );
}

const TOOLS = [
  { key: "heading", label: "Heading", icon: Heading },
  { key: "bold", label: "Bold", icon: Bold },
  { key: "list", label: "List", icon: List },
  { key: "steps", label: "Numbered list", icon: ListOrdered },
  { key: "quote", label: "Quote", icon: Quote },
  { key: "link", label: "Link", icon: Link2 },
] as const;

/** The words, with buttons for people who don't want to remember the marks. */
function Body({ value, onChange, onAsk }: { value: string; onChange: (v: string) => void; onAsk?: () => void }) {
  const box = useRef<HTMLTextAreaElement>(null);
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  /** Puts new words in place of what's selected, then selects part of them so typing goes on from there. */
  const put = (from: number, to: number, text: string, select: [number, number]) => {
    onChange(value.slice(0, from) + text + value.slice(to));
    requestAnimationFrame(() => {
      box.current?.focus();
      box.current?.setSelectionRange(from + select[0], from + select[1]);
    });
  };
  const at = () => [box.current?.selectionStart ?? value.length, box.current?.selectionEnd ?? value.length] as const;
  const wrap = (before: string, after: string, empty: string) => {
    const [a, b] = at();
    const text = value.slice(a, b) || empty;
    put(a, b, before + text + after, [before.length, before.length + text.length]);
  };
  const lines = (mark: (n: number) => string) => {
    const [a, b] = at();
    const from = value.lastIndexOf("\n", a - 1) + 1;
    const end = value.indexOf("\n", b);
    const to = end < 0 ? value.length : end;
    const text = value
      .slice(from, to)
      .split("\n")
      .map((l, i) => mark(i + 1) + l.replace(/^(#{1,3}|[-*>]|\d{1,2}[.)])\s+/, ""))
      .join("\n");
    put(from, to, text, [text.length, text.length]);
  };
  const picture = async (f: File | undefined) => {
    if (!f) return;
    if (!f.type.startsWith("image/")) return void toast.error("Choose a PNG, JPG or WebP picture.");
    const [a, b] = at();
    setBusy(true);
    try {
      const r = await addPageImageAction(await toSmallImage(f, 1600));
      if (!r.ok) return void toast.error(r.message ?? "Couldn't save the picture.");
      const before = a && !value.slice(0, a).endsWith("\n\n") ? "\n\n" : "";
      const line = pictureLine((r.data as { id: string }).id, PICTURE_WORDS);
      put(a, b, `${before}${line}\n\n`, [before.length + 2, before.length + 2 + PICTURE_WORDS.length]);
    } catch {
      toast.error("We couldn't read that picture. Try a PNG or JPG.");
    } finally {
      setBusy(false);
      if (file.current) file.current.value = "";
    }
  };
  const use = (tool: (typeof TOOLS)[number]["key"]) => {
    if (tool === "bold") return wrap("**", "**", "bold words");
    if (tool === "link") return wrap("[", "](https://)", "words to tap");
    lines({ heading: () => "# ", list: () => "- ", steps: (n: number) => `${n}. `, quote: () => "> " }[tool]);
  };
  return (
    <Field label="Post" htmlFor="po-body" hint="Put a YouTube or Vimeo link on a line of its own to show the video there.">
      <div className="mb-1.5 flex flex-wrap items-center gap-0.5">
        {TOOLS.map(({ key, label, icon: Icon }) => (
          <Button key={key} type="button" size="icon-sm" variant="ghost" aria-label={label} title={label} onClick={() => use(key)}>
            <Icon />
          </Button>
        ))}
        <input ref={file} type="file" accept="image/png,image/jpeg,image/webp" className="sr-only" tabIndex={-1} aria-label="Picture for the post" onChange={(e) => void picture(e.target.files?.[0])} />
        <Button type="button" size="icon-sm" variant="ghost" aria-label="Picture in the post" title="Picture in the post" loading={busy} onClick={() => file.current?.click()}>
          <ImagePlus />
        </Button>
        {onAsk && (
          <Button type="button" size="sm" variant="ghost" className="ml-auto" onClick={onAsk}>
            <PenLine /> Draft with AI
          </Button>
        )}
      </div>
      <Textarea ref={box} id="po-body" rows={20} value={value} onChange={(e) => onChange(e.target.value)} maxLength={MAX_BODY} className="text-[14.5px] leading-relaxed" />
    </Field>
  );
}

function AskDraft({ title, replaces, onClose, onText }: { title: string; replaces: boolean; onClose: () => void; onText: (t: string) => void }) {
  const [notes, setNotes] = useState("");
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    const r = await draftPostAction(title, notes);
    setBusy(false);
    if (r.ok) onText((r.data as { text: string }).text);
    else toast.error(r.message ?? "That didn't work. Try again.");
  };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent title="Draft it with AI" description={`It writes from the title and your notes, and leaves a gap where it doesn't know something.${replaces ? " It replaces what you have now." : ""}`}>
        <DialogBody>
          <Field label="Your notes" htmlFor="po-notes" hint="What only you know makes the post worth reading: numbers, a story, an opinion.">
            <Textarea id="po-notes" rows={6} maxLength={4000} value={notes} onChange={(e) => setNotes(e.target.value)} />
          </Field>
          {title.trim().length < 5 && <p className="mt-3 text-[13px] text-muted-foreground">Write the title first, so there&apos;s something to go on.</p>}
        </DialogBody>
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            Cancel
          </Button>
          <Button loading={busy} disabled={title.trim().length < 5} onClick={() => void go()}>
            Write a draft
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
