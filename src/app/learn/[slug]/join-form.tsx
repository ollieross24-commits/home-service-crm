"use client";
import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { EmailInput } from "@/components/email-input";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { adClick } from "@/lib/ad-clicks";
import { joinCourseAction } from "../actions";

type Result = { token: string } | { already: true; emailed: boolean; agency: string };

export function JoinForm({ slug, agency }: { slug: string; agency: string }) {
  const router = useRouter();
  const [v, setV] = useState({ name: "", email: "", company: "", site: "" });
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [known, setKnown] = useState<{ emailed: boolean } | null>(null);
  const [pending, go] = useTransition();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => {
    setV((x) => ({ ...x, [k]: e.target.value }));
    setErrors((x) => ({ ...x, [k]: undefined }));
  };
  if (known)
    return (
      <div role="status">
        <h2 className="text-[18px] font-semibold">You already have a place</h2>
        <p className="mt-2 text-[15.5px] text-muted-foreground">
          {known.emailed ? `We sent your link to ${v.email}. Open it to carry on where you left off.` : `Ask ${agency} for your link, and you'll carry on where you left off.`}
        </p>
      </div>
    );
  return (
    <form
      noValidate
      className="space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        go(async () => {
          const r = await joinCourseAction(slug, { ...v, click: adClick(), timezone: Intl.DateTimeFormat().resolvedOptions().timeZone });
          if (!r.ok) {
            setErrors(r.fieldErrors ?? {});
            setProblem(r.fieldErrors && Object.keys(r.fieldErrors).length ? null : (r.message ?? "That didn't go through. Try again."));
            return;
          }
          const d = r.data as Result;
          if ("token" in d) router.push(`/learn/c/${d.token}`);
          else setKnown(d);
        });
      }}
    >
      <h2 className="text-[18px] font-semibold">Start the course</h2>
      <Field label="Your name" htmlFor="cj-name" required error={errors.name}>
        <Input id="cj-name" autoComplete="name" value={v.name} onChange={set("name")} maxLength={80} />
      </Field>
      <Field label="Email" htmlFor="cj-email" required error={errors.email}>
        <EmailInput id="cj-email" autoComplete="email" value={v.email} onChange={set("email")} maxLength={200} />
      </Field>
      <Field label="Business" htmlFor="cj-co">
        <Input id="cj-co" autoComplete="organization" value={v.company} onChange={set("company")} maxLength={120} />
      </Field>
      <input type="text" name="site" value={v.site} onChange={set("site")} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute left-[-9999px] h-px w-px opacity-0" />
      {problem && (
        <p role="alert" className="rounded-md bg-danger-soft px-3 py-2 text-[14px] text-danger">
          {problem}
        </p>
      )}
      <Button type="submit" size="lg" loading={pending} className="w-full">
        Start the first lesson
      </Button>
      <p className="text-[13px] text-muted-foreground">{agency} gets your name and email, and may write to you about the course and what they do.</p>
    </form>
  );
}
