"use client";
import { useState } from "react";
import { Copy } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { FIRST_POPUP, POPUP_WHEN, popupCode, type Popup, type PopupWhen } from "@/lib/form-embed";

/** When a form opens over somebody's website, and the code to paste for it. */
export function PopupCode({ id, of, script, title, color }: { id: string; of: Parameters<typeof popupCode>[1]; script: string; title: string; color?: string }) {
  const [p, setP] = useState<Popup>(FIRST_POPUP);
  const code = popupCode(p, of, { script, title, color });
  const digits = (v: string) => v.replace(/\D/g, "").slice(0, 3);
  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="When it opens" htmlFor={`${id}-when`}>
          <Select id={`${id}-when`} value={p.when} onChange={(e) => setP({ ...p, when: e.target.value as PopupWhen })}>
            {(Object.keys(POPUP_WHEN) as PopupWhen[]).map((k) => (
              <option key={k} value={k}>
                {POPUP_WHEN[k]}
              </option>
            ))}
          </Select>
        </Field>
        {p.when === "after" && (
          <Field label="Seconds" htmlFor={`${id}-seconds`}>
            <Input id={`${id}-seconds`} inputMode="numeric" value={p.seconds} onChange={(e) => setP({ ...p, seconds: digits(e.target.value) })} />
          </Field>
        )}
        {p.when === "scroll" && (
          <Field label="How far down, in percent" htmlFor={`${id}-percent`}>
            <Input id={`${id}-percent`} inputMode="numeric" value={p.percent} onChange={(e) => setP({ ...p, percent: digits(e.target.value) })} />
          </Field>
        )}
        {p.when === "button" ? (
          <Field label="Words on the button" htmlFor={`${id}-text`}>
            <Input id={`${id}-text`} value={p.text} maxLength={40} onChange={(e) => setP({ ...p, text: e.target.value })} />
          </Field>
        ) : (
          <Field label="If they close it, show it again" htmlFor={`${id}-again`}>
            <Select id={`${id}-again`} value={p.again} onChange={(e) => setP({ ...p, again: e.target.value })}>
              <option value="1">The next day</option>
              <option value="7">After a week</option>
              <option value="14">After two weeks</option>
              <option value="30">After a month</option>
              <option value="365">After a year</option>
            </Select>
          </Field>
        )}
      </div>
      <p className="text-[12.5px] text-muted-foreground">
        {p.when === "button" ? "The button shows where you paste this." : p.when === "leave" ? "It opens when their mouse leaves the page at the top. Phones have no mouse, so there it opens after 30 seconds. Paste it anywhere on the page." : "Paste it anywhere on the page."} {p.when !== "button" && "Whoever sent it in doesn't get it again."}
      </p>
      <div className="relative">
        <pre className="max-h-48 overflow-auto whitespace-pre-wrap break-all rounded-lg bg-surface-2 p-3 pr-12 text-[11.5px]">{code}</pre>
        <Button size="icon-sm" variant="secondary" className="absolute right-2 top-2" aria-label="Copy the pop-up code" onClick={() => void navigator.clipboard.writeText(code).then(() => toast.success("Copied"), () => toast.error("Couldn't copy. Select the code instead."))}>
          <Copy />
        </Button>
      </div>
    </div>
  );
}
