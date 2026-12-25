"use client";
import { useEffect, useState, useTransition } from "react";
import { CreditCard, Lock } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { openedAction, payAction } from "./actions";

export function PayForm({ token, total, needs, us }: { token: string; total: string; needs: { name: boolean; email: boolean }; us: string }) {
  const [who, setWho] = useState({ name: "", email: "" });
  const [error, setError] = useState<string | null>(null);
  const [errs, setErrs] = useState<Record<string, string[] | undefined>>({});
  const [pending, go] = useTransition();
  useEffect(() => {
    const t = setTimeout(() => void openedAction(token), 2500);
    return () => clearTimeout(t);
  }, [token]);
  return (
    <form
      noValidate
      className="mt-6 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        go(async () => {
          setError(null);
          setErrs({});
          const r = await payAction(token, who);
          if (r.ok) window.location.href = String(r.data);
          else if (r.fieldErrors) setErrs(r.fieldErrors);
          else setError(r.message ?? "That didn't work. Try again.");
        });
      }}
    >
      {needs.name && (
        <Field label="Your name" htmlFor="pay-name" error={errs.name}>
          <Input id="pay-name" autoComplete="name" value={who.name} onChange={(e) => setWho({ ...who, name: e.target.value })} maxLength={80} className="h-11 text-[16px]" />
        </Field>
      )}
      {needs.email && (
        <Field label="Email for your receipt" htmlFor="pay-email" error={errs.email}>
          <Input id="pay-email" type="email" autoComplete="email" inputMode="email" value={who.email} onChange={(e) => setWho({ ...who, email: e.target.value })} maxLength={200} className="h-11 text-[16px]" />
        </Field>
      )}
      {error && <Alert tone="danger">{error}</Alert>}
      <Button type="submit" size="lg" loading={pending} className="h-12 w-full text-[16px]">
        <CreditCard /> Pay {total} by card
      </Button>
      <p className="flex items-start gap-1.5 text-[13px] leading-snug text-muted-foreground">
        <Lock className="mt-0.5 size-3 shrink-0" />
        <span>You pay on Stripe&apos;s page. {us} never sees your card number.{!needs.email && " Your receipt goes to the email address they have for you."}</span>
      </p>
    </form>
  );
}
