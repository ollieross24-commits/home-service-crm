"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Star } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { MAX_QUOTE, RATING_WORDS, isGood } from "@/lib/reviews";
import { cn } from "@/lib/utils";
import { leaveNoteAction, leaveWordsAction, rateAction, rateFromLinkAction, takeBackWordsAction, toGoogleAction } from "./actions";

type Org = { name: string; logo: string | null; googleUrl: string | null; phone: string | null; /** Reviews show on their own website, so words for it are welcome. */ wall: boolean };
type Words = { quote: string; name: string };

function Stars({ value, onPick, disabled }: { value: number; onPick: (n: number) => void; disabled: boolean }) {
  const [hover, setHover] = useState(0);
  const lit = hover || value;
  return (
    <div role="radiogroup" aria-label="Your rating" className="flex justify-center" onMouseLeave={() => setHover(0)}>
      {[1, 2, 3, 4, 5].map((n) => (
        <button key={n} type="button" role="radio" aria-checked={value === n} aria-label={`${n} ${n === 1 ? "star" : "stars"}, ${RATING_WORDS[n].toLowerCase()}`} disabled={disabled} onMouseEnter={() => setHover(n)} onClick={() => onPick(n)} className="rounded-lg p-1.5 transition-transform active:scale-95 disabled:cursor-default">
          <Star strokeWidth={1.5} className={cn("size-11 transition-colors", n <= lit ? "fill-[#f5a524] text-[#d98a0b]" : "fill-transparent text-border-strong")} />
        </button>
      ))}
    </div>
  );
}

/** `token` is a private link; `slug` is the shared link or QR code, which has no rating yet. */
export function RateView({ org, token, slug, firstName, stranger, initial }: { org: Org; token?: string; slug?: string; firstName?: string | null; /** Came from the shared link, so we don't know who they are. */ stranger?: boolean; initial: { rating: number | null; noted: boolean; words?: Words | null; name?: string } }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [rating, setRating] = useState(initial.rating ?? 0);
  const [noted, setNoted] = useState(initial.noted);
  const [name, setName] = useState("");
  const [comment, setComment] = useState("");
  const [contact, setContact] = useState(false);
  const [reach, setReach] = useState("");
  const [error, setError] = useState<string | null>(null);

  const pick = (n: number) => {
    const before = rating;
    setRating(n);
    setError(null);
    start(async () => {
      const r = token ? await rateAction(token, n) : await rateFromLinkAction(slug!, n);
      if (!r.ok) {
        setRating(before);
        setError(r.message ?? "That didn't go through. Please try again.");
      } else if (!token) router.replace(`/rate/${(r.data as { token: string }).token}`);
    });
  };
  const send = () =>
    start(async () => {
      setError(null);
      const r = await leaveNoteAction(token!, { comment, wantsContact: contact, name, contact: reach });
      if (r.ok) setNoted(true);
      else setError(Object.values(r.fieldErrors ?? {})[0]?.[0] ?? r.message ?? "That didn't send. Please try again.");
    });

  const good = rating > 0 && isGood(rating);
  const low = rating > 0 && !good;
  const google = (label: string, main: boolean) =>
    org.googleUrl && (
      <a href={org.googleUrl} target="_blank" rel="noopener noreferrer" onClick={() => void toGoogleAction(token!)} className={main ? cn(buttonVariants({ size: "lg" }), "w-full") : "text-[14px] text-muted-foreground underline underline-offset-4 hover:text-foreground"}>
        {label}
      </a>
    );

  return (
    <main className="w-full max-w-md text-center">
      {org.logo && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={org.logo} alt="" className="mx-auto mb-6 max-h-16 max-w-[200px] object-contain" />
      )}
      <h1 className="text-balance text-[26px] font-semibold leading-tight">{rating ? (good ? "Thank you" : noted ? `Thanks for telling ${org.name}` : "Sorry it wasn't better") : `How did ${org.name} do${firstName ? `, ${firstName}` : ""}?`}</h1>
      {!rating && <p className="mt-2 text-[15px] text-muted-foreground">Tap a star.</p>}

      <div className="mt-6">
        <Stars value={rating} onPick={pick} disabled={pending || noted} />
        <p aria-live="polite" className="mt-2 h-5 text-[14px] text-muted-foreground">
          {rating ? RATING_WORDS[rating] : ""}
        </p>
      </div>

      {token && good && (
        <div className="mt-6 space-y-3">
          {org.googleUrl ? (
            <>
              <p className="text-[15px]">Would you say the same on Google? It helps neighbours find {org.name}.</p>
              {google("Leave a Google review", true)}
            </>
          ) : (
            <p className="text-[15px]">{org.name} will see your rating.</p>
          )}
        </div>
      )}

      {token && (good || initial.words) && <WordsForm token={token} org={org} sent={initial.words ?? null} name={initial.name ?? ""} canWrite={good && org.wall} />}

      {token && low && !noted && (
        <form className="mt-6 space-y-4 text-left" onSubmit={(e) => { e.preventDefault(); send(); }}>
          <Field label="What went wrong?" htmlFor="rv-why" hint={`Only ${org.name} sees this.`} required>
            <Textarea id="rv-why" rows={4} value={comment} onChange={(e) => setComment(e.target.value)} maxLength={2000} />
          </Field>
          <label className="flex items-center gap-2.5 text-[15px]">
            <Checkbox checked={contact} onCheckedChange={(c) => setContact(c === true)} /> Please contact me about it
          </label>
          {stranger && contact && (
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Your name" htmlFor="rv-name">
                <Input id="rv-name" value={name} onChange={(e) => setName(e.target.value)} maxLength={80} autoComplete="name" />
              </Field>
              <Field label="Phone or email" htmlFor="rv-reach" required>
                <Input id="rv-reach" value={reach} onChange={(e) => setReach(e.target.value)} maxLength={120} />
              </Field>
            </div>
          )}
          <Button type="submit" size="lg" className="w-full" loading={pending} disabled={comment.trim().length < 2 || (!!stranger && contact && !reach.trim())}>
            Send to {org.name}
          </Button>
        </form>
      )}
      {token && low && noted && <p className="mt-6 text-[15px]">They have your note{org.phone ? ` and you can also call them at ${org.phone}` : ""}.</p>}
      {token && low && org.googleUrl && <p className="mt-6">{google("Leave a Google review", false)}</p>}

      {error && (
        <p role="alert" className="mt-4 text-[14px] text-danger">
          {error}
        </p>
      )}
    </main>
  );
}

/** A few words for the business's own website, with a clear yes, and a way to take them back later. */
function WordsForm({ token, org, sent, name: known, canWrite }: { token: string; org: Org; sent: Words | null; name: string; canWrite: boolean }) {
  const [pending, start] = useTransition();
  const [words, setWords] = useState(sent);
  const [open, setOpen] = useState(!org.googleUrl);
  const [quote, setQuote] = useState("");
  const [name, setName] = useState(known);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [error, setError] = useState<string | null>(null);
  const failed = (r: { message?: string; fieldErrors?: Record<string, string[] | undefined> }) => {
    setErrors(r.fieldErrors ?? {});
    setError(r.fieldErrors ? null : (r.message ?? "That didn't go through. Please try again."));
  };
  const send = () =>
    start(async () => {
      const r = await leaveWordsAction(token, { quote, name });
      if (!r.ok) return failed(r);
      setErrors({});
      setError(null);
      setWords(r.data as Words);
    });
  const takeBack = () =>
    start(async () => {
      const r = await takeBackWordsAction(token);
      if (!r.ok) return failed(r);
      setError(null);
      setQuote(words?.quote ?? "");
      setName(words?.name || known);
      setOpen(true);
      setWords(null);
    });
  const alert = error && (
    <p role="alert" className="text-[14px] text-danger">
      {error}
    </p>
  );
  if (words)
    return (
      <section aria-label="What you wrote" className="mt-8 space-y-3 border-t border-border pt-6 text-left">
        <p className="text-[14px] text-muted-foreground">You wrote this for {org.name}&apos;s website:</p>
        <blockquote className="whitespace-pre-wrap break-words text-[15px]">{words.quote}</blockquote>
        <p className="text-[14px] text-muted-foreground">{words.name}</p>
        <Button variant="secondary" size="sm" loading={pending} onClick={takeBack}>
          Take it back
        </Button>
        {alert}
      </section>
    );
  if (!canWrite) return null;
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className="mt-6 text-[14px] text-muted-foreground underline underline-offset-4 hover:text-foreground">
        Write a few words for {org.name}&apos;s website
      </button>
    );
  return (
    <form className="mt-8 space-y-4 border-t border-border pt-6 text-left" onSubmit={(e) => { e.preventDefault(); send(); }}>
      <Field label={`A few words for ${org.name}'s website`} htmlFor="rv-words" error={errors.quote} required>
        <Textarea id="rv-words" rows={4} value={quote} onChange={(e) => setQuote(e.target.value)} maxLength={MAX_QUOTE} />
      </Field>
      <Field label="Name to show" htmlFor="rv-as" error={errors.name} required>
        <Input id="rv-as" value={name} onChange={(e) => setName(e.target.value)} maxLength={60} />
      </Field>
      <Button type="submit" size="lg" variant="secondary" className="w-full" loading={pending} disabled={quote.trim().length < 5 || !name.trim()}>
        Send, and yes, you can show it
      </Button>
      <p className="text-[13px] leading-5 text-muted-foreground">{org.name} can show your words, your stars and this name on its website. You can take them back on this page whenever you like.</p>
      {alert}
    </form>
  );
}
