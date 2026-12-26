"use client";
import { useState, type ReactNode } from "react";
import { Globe, Pencil, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardHeader } from "@/components/ui/card";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { ANSWER_MAX, NOTE_MAX, type SiteFact } from "@/lib/ai-training";
import { checkWords } from "@/lib/ai-check";
import { formatInTz } from "@/lib/dates";
import { useRun } from "@/lib/use-run";
import { cn } from "@/lib/utils";
import type { SiteReading, Training as T, TrainingNote } from "@/server/domain/ai/training";
import { askMoreAction, deleteNoteAction, keepFactsAction, readWebsiteAction, saveAnswerAction, saveNoteAction, skipQuestionAction, tryReplyAction } from "./actions";

export function Training({ t, business, tz }: { t: T; business: string; tz: string }) {
  return (
    <div className="space-y-5">
      <Questions t={t} business={business} />
      <Website t={t} tz={tz} />
      <Rules notes={t.notes.filter((n) => n.kind === "rule")} />
      <TryIt />
    </div>
  );
}

function Questions({ t, business }: { t: T; business: string }) {
  const { pending, run } = useRun();
  const [picked, setPicked] = useState<string | null>(null);
  const answers = new Map(t.notes.filter((n) => n.kind === "answer").map((n) => [n.key, n]));
  const open = t.questions.filter((q) => !answers.has(q.key) && !t.skipped.includes(q.key));
  const later = t.questions.filter((q) => !answers.has(q.key) && t.skipped.includes(q.key));
  const done = t.questions.filter((q) => answers.has(q.key));
  const now = t.questions.find((q) => q.key === picked) ?? open[0];
  const asked = t.questions.length;
  return (
    <Card>
      <CardHeader title="Questions" description={`What you answer here is used in every draft for ${business}.`} actions={<span className="text-small tabular text-muted-foreground">{`${done.length} of ${asked} answered`}</span>} />
      <div className="h-1 bg-surface-2" role="progressbar" aria-valuemin={0} aria-valuemax={asked} aria-valuenow={done.length} aria-label="Questions answered">
        <div className="h-full bg-primary" style={{ width: `${(done.length / asked) * 100}%` }} />
      </div>
      <CardBody>
        {now ? (
          <Answer
            key={now.key}
            q={now}
            had={answers.get(now.key)?.body ?? ""}
            pending={pending}
            onSave={(v) => run(() => saveAnswerAction(now.key, v), () => setPicked(null))}
            onSkip={answers.has(now.key) || t.skipped.includes(now.key) ? () => setPicked(null) : () => run(() => skipQuestionAction(now.key), () => setPicked(null))}
            skipLabel={answers.has(now.key) || t.skipped.includes(now.key) ? "Close" : "Skip for now"}
          />
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="max-w-prose text-body text-muted-foreground">That&apos;s every question. The AI can look through what it knows and ask about what&apos;s missing.</p>
            <Button variant="secondary" loading={pending} onClick={() => run(askMoreAction)}>
              Ask me more
            </Button>
          </div>
        )}
      </CardBody>
      {(done.length > 0 || later.length > 0) && (
        <ul className="divide-y divide-border border-t border-border">
          {[...done, ...later].map((q) => (
            <li key={q.key} className="flex items-start gap-3 px-5 py-3">
              <div className="min-w-0 flex-1">
                <p className="text-small text-muted-foreground">{q.question}</p>
                {answers.has(q.key) ? <p className="mt-0.5 whitespace-pre-wrap text-body [overflow-wrap:anywhere]">{answers.get(q.key)!.body}</p> : <p className="mt-0.5 text-body text-subtle-foreground">Skipped</p>}
              </div>
              <Button size="sm" variant="ghost" aria-label={`${answers.has(q.key) ? "Edit" : "Answer"}: ${q.question}`} onClick={() => setPicked(q.key)}>
                {answers.has(q.key) ? "Edit" : "Answer"}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Card>
  );
}

function Answer({ q, had, pending, onSave, onSkip, skipLabel }: { q: T["questions"][number]; had: string; pending: boolean; onSave: (v: string) => void; onSkip: () => void; skipLabel: string }) {
  const [v, setV] = useState(had);
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        onSave(v);
      }}
    >
      <label htmlFor="ai-answer" className="block text-heading font-semibold">
        {q.question}
      </label>
      {q.why && (
        <p id="ai-why" className="mt-1 max-w-prose text-small text-muted-foreground">
          {q.why}
          {q.inside && " Customers never see it."}
        </p>
      )}
      <Textarea id="ai-answer" aria-describedby={q.why ? "ai-why" : undefined} className="mt-3" rows={4} maxLength={ANSWER_MAX} value={v} onChange={(e) => setV(e.target.value)} placeholder={q.placeholder ? `For example: ${q.placeholder}` : undefined} />
      <div className="mt-3 flex items-center gap-2">
        <Button type="submit" loading={pending} disabled={v.trim() === had || (!v.trim() && !had)}>
          {had && !v.trim() ? "Delete answer" : "Save answer"}
        </Button>
        <Button type="button" variant="ghost" disabled={pending} onClick={onSkip}>
          {skipLabel}
        </Button>
      </div>
    </form>
  );
}

function Website({ t, tz }: { t: T; tz: string }) {
  const { pending, run } = useRun();
  const [url, setUrl] = useState(t.website ?? "");
  const [pasting, setPasting] = useState(false);
  const [pasted, setPasted] = useState("");
  const [busy, setBusy] = useState(false);
  const [found, setFound] = useState<SiteReading | null>(null);
  const [out, setOut] = useState<Set<number>>(new Set());
  const facts = t.notes.filter((n) => n.kind === "website");
  const read = async () => {
    setBusy(true);
    const r = await readWebsiteAction(pasting ? { pasted } : { url }).catch(() => null);
    setBusy(false);
    if (!r?.ok) {
      toast.error(r?.message ?? "Reading took too long. Try again.");
      return;
    }
    const got = r.data as SiteReading;
    if (!got.facts.length) {
      toast.info("It read everything and found nothing new to learn.");
      return;
    }
    setOut(new Set());
    setFound(got);
  };
  const keep = found?.facts.filter((_, i) => !out.has(i)) ?? [];
  return (
    <Card>
      <CardHeader title="Your website" description="It reads your pages and lists the facts it finds. You choose which ones it keeps." />
      <CardBody>
        {found ? (
          <div>
            <p className="text-body">
              {found.facts.length} fact{found.facts.length === 1 ? "" : "s"} found{found.pages.length ? ` on ${found.pages.length} page${found.pages.length === 1 ? "" : "s"}` : ""}. Untick anything that&apos;s wrong or out of date.
            </p>
            <ul className="mt-3 divide-y divide-border rounded-lg border border-border">
              {found.facts.map((f, i) => (
                <li key={i}>
                  <label className="flex cursor-pointer items-start gap-3 px-3.5 py-2.5 hover:bg-surface-2">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 shrink-0 accent-[var(--primary)]"
                      checked={!out.has(i)}
                      onChange={() => {
                        const next = new Set(out);
                        if (!next.delete(i)) next.add(i);
                        setOut(next);
                      }}
                    />
                    <span className={cn("min-w-0 text-body [overflow-wrap:anywhere]", out.has(i) && "text-subtle-foreground line-through")}>
                      {f.fact}
                      <From f={f} />
                    </span>
                  </label>
                </li>
              ))}
            </ul>
            <div className="mt-3 flex items-center gap-2">
              <Button loading={pending} disabled={!keep.length} onClick={() => run(() => keepFactsAction({ facts: keep, website: found.website, pages: found.pages }), () => { setFound(null); setPasting(false); setPasted(""); })}>
                Keep {keep.length} fact{keep.length === 1 ? "" : "s"}
              </Button>
              <Button variant="ghost" disabled={pending} onClick={() => setFound(null)}>
                Cancel
              </Button>
            </div>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void read();
            }}
          >
            {pasting ? (
              <Field label="Words from your website" htmlFor="ai-paste" hint="For a site that can't be read from here, or a Facebook page. Copy its text and paste all of it.">
                <Textarea id="ai-paste" rows={8} maxLength={22_000} value={pasted} onChange={(e) => setPasted(e.target.value)} />
              </Field>
            ) : (
              <Field label="Address" htmlFor="ai-url">
                <Input id="ai-url" inputMode="url" autoComplete="url" autoCapitalize="none" spellCheck={false} value={url} onChange={(e) => setUrl(e.target.value)} placeholder="yourbusiness.com" />
              </Field>
            )}
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Button type="submit" loading={busy} disabled={pasting ? pasted.trim().length < 120 : url.trim().length < 4}>
                {busy ? "Reading" : pasting ? "Read these words" : t.siteReadAt ? "Read it again" : "Read my website"}
              </Button>
              <Button type="button" variant="ghost" disabled={busy} onClick={() => setPasting(!pasting)}>
                {pasting ? "Use the address" : "Paste the words instead"}
              </Button>
              {busy && <p className="text-small text-muted-foreground">This can take up to a minute.</p>}
            </div>
            {t.siteReadAt && !busy && (
              <p className="mt-3 flex items-start gap-1.5 text-small text-muted-foreground">
                <Globe className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                Last read {formatInTz(t.siteReadAt, tz, "MMM d, yyyy")}, {t.sitePages.length} page{t.sitePages.length === 1 ? "" : "s"}
              </p>
            )}
          </form>
        )}
      </CardBody>
      {facts.length > 0 && <Notes notes={facts} />}
    </Card>
  );
}

const From = ({ f }: { f: Pick<SiteFact, "page"> }) => (f.page ? <span className="block text-small text-muted-foreground no-underline">{f.page === "/" ? "Front page" : f.page}</span> : null);

function Rules({ notes }: { notes: TrainingNote[] }) {
  const { pending, run } = useRun();
  const [v, setV] = useState("");
  return (
    <Card>
      <CardHeader title="Rules and prices to remember" description="One at a time. Ask Squall adds to this list when you tell it to remember something." />
      <CardBody>
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            run(() => saveNoteAction(v), () => setV(""));
          }}
        >
          <Input aria-label="A rule or price" maxLength={NOTE_MAX} value={v} onChange={(e) => setV(e.target.value)} placeholder="Gutters are $4 a foot, $150 at least" />
          <Button type="submit" variant="secondary" loading={pending} disabled={v.trim().length < 2} className="self-start">
            Add
          </Button>
        </form>
      </CardBody>
      {notes.length > 0 && <Notes notes={notes} />}
    </Card>
  );
}

function Notes({ notes }: { notes: TrainingNote[] }) {
  const { pending, run } = useRun();
  const [editing, setEditing] = useState<{ id: string; v: string } | null>(null);
  return (
    <ul className="divide-y divide-border border-t border-border">
      {notes.map((n) => (
        <li key={n.id} className="px-5 py-2.5">
          {editing?.id === n.id ? (
            <form
              className="space-y-2"
              onSubmit={(e) => {
                e.preventDefault();
                run(() => saveNoteAction(editing.v, n.id), () => setEditing(null));
              }}
            >
              <Textarea autoFocus aria-label="Edit" rows={2} maxLength={NOTE_MAX} value={editing.v} onChange={(e) => setEditing({ id: n.id, v: e.target.value })} />
              <div className="flex gap-2">
                <Button size="sm" type="submit" loading={pending} disabled={editing.v.trim().length < 2}>
                  Save
                </Button>
                <Button size="sm" type="button" variant="ghost" onClick={() => setEditing(null)}>
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <div className="flex items-start gap-2">
              <p className="min-w-0 flex-1 py-1 text-body [overflow-wrap:anywhere]">
                {n.body}
                {n.kind === "website" && <From f={{ page: n.source }} />}
              </p>
              <Act label={`Edit: ${n.body}`} onClick={() => setEditing({ id: n.id, v: n.body })}>
                <Pencil />
              </Act>
              <Act label={`Delete: ${n.body}`} disabled={pending} onClick={() => run(() => deleteNoteAction(n.id))}>
                <Trash2 />
              </Act>
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
const Act = ({ label, children, ...p }: { label: string; children: ReactNode; disabled?: boolean; onClick: () => void }) => (
  <Button size="icon-sm" variant="ghost" className="text-muted-foreground" aria-label={label} {...p}>
    {children}
  </Button>
);

function TryIt() {
  const [q, setQ] = useState("");
  const [busy, setBusy] = useState(false);
  const [a, setA] = useState<{ q: string; text: string; check: string[] } | null>(null);
  const go = async () => {
    setBusy(true);
    const r = await tryReplyAction(q).catch(() => null);
    setBusy(false);
    if (r?.ok) setA({ q, ...(r.data as { text: string; check: string[] }) });
    else toast.error(r?.message ?? "That didn't work. Try again.");
  };
  return (
    <Card>
      <CardHeader title="Try it" description="Ask what a customer would ask. This only shows you the answer, nobody gets it." />
      <CardBody>
        <form
          className="flex flex-col gap-2 sm:flex-row"
          onSubmit={(e) => {
            e.preventDefault();
            void go();
          }}
        >
          <Input aria-label="A customer's question" maxLength={600} value={q} onChange={(e) => setQ(e.target.value)} placeholder="How much for a two-storey house, and are you insured?" />
          <Button type="submit" variant="secondary" loading={busy} disabled={q.trim().length < 5} className="self-start">
            See the answer
          </Button>
        </form>
        {a && (
          <div className="mt-4" aria-live="polite">
            <p className="text-small text-muted-foreground">{a.q}</p>
            <p className="mt-1.5 max-w-prose whitespace-pre-wrap rounded-lg bg-surface-2 px-3.5 py-2.5 text-body [overflow-wrap:anywhere]">{a.text}</p>
            <p className={cn("mt-1.5 max-w-prose text-small", a.check.length ? "text-warning-text" : "text-muted-foreground")}>{checkWords(a.check) ?? "Not right? Add the missing fact above and try again."}</p>
          </div>
        )}
      </CardBody>
    </Card>
  );
}
