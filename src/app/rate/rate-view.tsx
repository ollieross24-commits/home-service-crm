"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Star } from "lucide-react";
import { Button, buttonVariants } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/switch";
import { RATING_WORDS, isGood } from "@/lib/reviews";
import { cn } from "@/lib/utils";
import { leaveNoteAction, rateAction, rateFromLinkAction, toGoogleAction } from "./actions";

type Org = { name: string; logo: string | null; googleUrl: string | null; phone: string | null };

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
export function RateView({ org, token, slug, firstName, stranger, initial }: { org: Org; token?: string; slug?: string; firstName?: string | null; /** Came from the shared link, so we don't know who they are. */ stranger?: boolean; initial: { rating: number | null; noted: boolean } }) {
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
