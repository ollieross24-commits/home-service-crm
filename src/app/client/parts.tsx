"use client";
import { useEffect, useState, useTransition } from "react";
import { EmailInput } from "@/components/email-input";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { askAgainAction, seenAction } from "./actions";

export function Seen({ token }: { token: string }) {
  useEffect(() => {
    const t = setTimeout(() => void seenAction(token), 2500);
    return () => clearTimeout(t);
  }, [token]);
  return null;
}

/** Sends somebody their own link again. It never says whether the address is known. */
export function AskAgain({ slug, name }: { slug: string; name: string }) {
  const [email, setEmail] = useState("");
  const [site, setSite] = useState("");
  const [asked, setAsked] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (asked)
    return (
      <div role="status" className="rounded-lg border border-border bg-surface p-5 text-[16px] leading-relaxed">
        <p className="font-medium">Look in your email</p>
        <p className="mt-1 text-muted-foreground">
          If {name} sent a link to <span className="break-words text-foreground">{asked}</span> before, it&apos;s on its way again. Nothing after a few minutes? Try the address they normally write to.
        </p>
        <button type="button" onClick={() => setAsked(null)} className="mt-3 min-h-11 text-[15px] font-medium underline underline-offset-4">
          Try another address
        </button>
      </div>
    );
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        setProblem(null);
        start(async () => {
          const r = await askAgainAction(slug, { email, site });
          if (r.ok) setAsked(email.trim());
          else setProblem(r.fieldErrors?.email?.[0] ?? r.message ?? "That didn't work. Try again.");
        });
      }}
    >
      <Field label="Your email" htmlFor="ca-email" error={problem ?? undefined}>
        <EmailInput id="ca-email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" maxLength={200} className="h-12 text-[16px]" aria-invalid={Boolean(problem)} />
      </Field>
      <input type="text" name="site" value={site} onChange={(e) => setSite(e.target.value)} tabIndex={-1} autoComplete="off" aria-hidden className="absolute -left-[9999px] size-px" />
      <Button type="submit" size="lg" loading={pending}>
        Email me the link
      </Button>
    </form>
  );
}
