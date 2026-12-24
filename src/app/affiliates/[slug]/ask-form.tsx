"use client";
import { useState, useTransition } from "react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Textarea } from "@/components/ui/input";
import { Alert } from "@/components/ui/misc";
import { Checkbox } from "@/components/ui/switch";
import { askToJoinAction } from "../actions";

export function AskForm({ slug, rules, name }: { slug: string; rules: string | null; name: string }) {
  const [v, setV] = useState({ name: "", company: "", email: "", phone: "", pitch: "", site: "" });
  const [agreed, setAgreed] = useState(false);
  const [errors, setErrors] = useState<Record<string, string[] | undefined>>({});
  const [problem, setProblem] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [pending, go] = useTransition();
  const set = (k: keyof typeof v) => (e: { target: { value: string } }) => {
    setV((x) => ({ ...x, [k]: e.target.value }));
    setErrors((x) => ({ ...x, [k]: undefined }));
  };
  if (sent)
    return (
      <Alert tone="success" title="Thanks, we got it" className="mt-8">
        {name} reads every request. If it&apos;s a yes, they&apos;ll send your link to {v.email}.
      </Alert>
    );
  return (
    <form
      noValidate
      className="mt-8 space-y-4"
      onSubmit={(e) => {
        e.preventDefault();
        go(async () => {
          const r = await askToJoinAction(slug, { ...v, agreed: agreed as true });
          if (r.ok) return setSent(true);
          setErrors(r.fieldErrors ?? {});
          setProblem(r.fieldErrors && Object.keys(r.fieldErrors).length ? null : (r.message ?? "That didn't go through. Try again."));
        });
      }}
    >
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Your name" htmlFor="as-name" required error={errors.name}>
          <Input id="as-name" autoComplete="name" value={v.name} onChange={set("name")} maxLength={80} />
        </Field>
        <Field label="Company" htmlFor="as-co">
          <Input id="as-co" autoComplete="organization" value={v.company} onChange={set("company")} maxLength={120} />
        </Field>
        <Field label="Email" htmlFor="as-email" required error={errors.email}>
          <Input id="as-email" type="email" autoComplete="email" value={v.email} onChange={set("email")} maxLength={200} />
        </Field>
        <Field label="Phone" htmlFor="as-phone">
          <Input id="as-phone" type="tel" autoComplete="tel" value={v.phone} onChange={set("phone")} maxLength={40} />
        </Field>
      </div>
      <Field label="Who would you tell about us?" htmlFor="as-pitch">
        <Textarea id="as-pitch" rows={3} value={v.pitch} onChange={set("pitch")} maxLength={1000} />
      </Field>
      <input type="text" name="site" value={v.site} onChange={set("site")} tabIndex={-1} autoComplete="off" aria-hidden="true" className="absolute left-[-9999px] h-px w-px opacity-0" />
      {rules && (
        <div>
          <h2 className="text-[13.5px] font-medium" id="as-rules">The rules</h2>
          <div role="region" aria-labelledby="as-rules" tabIndex={0} className="mt-1.5 max-h-56 overflow-y-auto whitespace-pre-line rounded-md border border-border bg-surface px-3.5 py-3 text-[14px]">
            {rules}
          </div>
        </div>
      )}
      <div>
        <label className="flex items-start gap-2.5 text-[14px]">
          <Checkbox className="mt-0.5" checked={agreed} onCheckedChange={(x) => { setAgreed(x === true); setErrors((y) => ({ ...y, agreed: undefined })); }} aria-describedby={errors.agreed ? "as-agree-err" : undefined} />
          {rules ? "I agree to these rules, and I'll say that I earn a commission when I recommend you." : "I'll say that I earn a commission when I recommend you."}
        </label>
        {errors.agreed && <p id="as-agree-err" className="mt-1 text-[12.5px] text-danger">{errors.agreed[0]}</p>}
      </div>
      {problem && <Alert tone="danger">{problem}</Alert>}
      <Button type="submit" size="lg" loading={pending} className="w-full">
        Ask to join
      </Button>
    </form>
  );
}
