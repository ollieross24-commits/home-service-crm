"use client";
import { Check, RotateCcw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { FORM_PRESETS, type FormDesign } from "@/lib/form-embed";
import type { FormSettings } from "@/server/db/schema";

const HEX = /^#[0-9a-f]{6}$/i;

/** Which preset the current settings match exactly, if any. */
function activePreset(s: FormSettings) {
  return FORM_PRESETS.find((p) => (Object.keys(p.design) as (keyof FormDesign)[]).every((k) => (p.design[k] ?? "") === (s[k] ?? "")))?.key;
}

/** Colours a preset swatch shows, so each tile hints at what it will look like. */
function swatch(d: FormDesign) {
  const dark = d.theme === "dark";
  return { bg: d.background === "transparent" ? "transparent" : dark ? "#151a23" : "#ffffff", ink: dark ? "#eef1f6" : "#1a1d24", line: dark ? "#2e3646" : "#d5d9e0" };
}

/** The form's look: ready-made styles to start from, then every detail can be changed. */
export function DesignEditor({ s, setS, canEdit }: { s: FormSettings; setS: (n: FormSettings) => void; canEdit: boolean }) {
  const upd = (patch: Partial<FormSettings>) => setS({ ...s, ...patch });
  const current = activePreset(s);
  const accent = HEX.test(s.accentColor ?? "") ? s.accentColor! : "#0f766e";
  const bgMode = s.background === "transparent" ? "transparent" : HEX.test(s.background ?? "") ? "custom" : "";
  const inkMode = HEX.test(s.textColor ?? "") ? "custom" : "";
  return (
    <div className="space-y-4 sm:col-span-2" role="group" aria-label="Form design">
      <div>
        <p className="text-[13.5px] font-medium">Start from a style</p>
        <p className="mb-2 text-[12.5px] text-muted-foreground">Pick one, then change anything below. Your button colour stays.</p>
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {FORM_PRESETS.map((p) => {
            const sw = swatch(p.design);
            const on = current === p.key;
            return (
              <button
                key={p.key}
                type="button"
                disabled={!canEdit}
                aria-pressed={on}
                onClick={() => upd({ ...p.design, accentColor: s.accentColor })}
                className={`group flex items-center gap-2.5 rounded-lg border p-2 text-left transition-colors hover:bg-surface-2 disabled:opacity-60 ${on ? "border-primary bg-primary/5" : "border-border"}`}
              >
                <span aria-hidden className="grid h-10 w-12 shrink-0 place-items-center rounded-md bg-[#e3e6eb] dark:bg-[#1c212b]">
                  <span className="block h-7 w-9 rounded-sm border p-1" style={{ background: sw.bg, borderColor: sw.line, borderRadius: p.design.corners === "square" ? 1 : p.design.corners === "round" ? 6 : 3 }}>
                    <span className="block h-1 w-5 rounded-full" style={{ background: sw.ink, opacity: 0.8 }} />
                    <span className="mt-1 block h-1.5 w-full" style={{ background: accent, borderRadius: p.design.button === "pill" ? 99 : 2, opacity: p.design.button === "outline" ? 0.45 : 1 }} />
                  </span>
                </span>
                <span className="min-w-0 flex-1">
                  <span className="flex items-center gap-1 text-[13px] font-medium">
                    {p.name}
                    {on && <Check className="size-3.5 text-primary" aria-label="In use" />}
                  </span>
                  <span className="block text-[11.5px] leading-snug text-muted-foreground">{p.note}</span>
                </span>
              </button>
            );
          })}
        </div>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Button colour" htmlFor="fb-color">
          <Input id="fb-color" type="color" value={accent} onChange={(e) => upd({ accentColor: e.target.value })} className="h-9 w-16 p-1" disabled={!canEdit} />
        </Field>
        <Field label="Button style" htmlFor="fb-button">
          <Select id="fb-button" value={s.button ?? "solid"} onChange={(e) => upd({ button: e.target.value as "solid" })} disabled={!canEdit}>
            <option value="solid">Solid</option>
            <option value="outline">Outlined</option>
            <option value="pill">Solid and fully round</option>
          </Select>
        </Field>
        <Field label="Look" htmlFor="fb-theme">
          <Select id="fb-theme" value={s.theme ?? "light"} onChange={(e) => upd({ theme: e.target.value as "light" })} disabled={!canEdit}>
            <option value="light">Light, for white or pale pages</option>
            <option value="dark">Dark, for dark pages</option>
          </Select>
        </Field>
        <Field label="Background" htmlFor="fb-bg">
          <div className="flex items-center gap-2">
            <Select
              id="fb-bg"
              value={bgMode}
              onChange={(e) => upd({ background: e.target.value === "custom" ? (HEX.test(s.background ?? "") ? s.background : "#f4f1ea") : e.target.value })}
              disabled={!canEdit}
            >
              <option value="">Match the look</option>
              <option value="transparent">None: show my page through</option>
              <option value="custom">Pick a colour</option>
            </Select>
            {bgMode === "custom" && <Input aria-label="Background colour" type="color" value={s.background} onChange={(e) => upd({ background: e.target.value })} className="h-9 w-14 shrink-0 p-1" disabled={!canEdit} />}
          </div>
        </Field>
        <Field label="Text colour" htmlFor="fb-ink">
          <div className="flex items-center gap-2">
            <Select id="fb-ink" value={inkMode} onChange={(e) => upd({ textColor: e.target.value === "custom" ? (s.theme === "dark" ? "#eef1f6" : "#1a1d24") : "" })} disabled={!canEdit}>
              <option value="">Match the look</option>
              <option value="custom">Pick a colour</option>
            </Select>
            {inkMode === "custom" && <Input aria-label="Text colour" type="color" value={s.textColor} onChange={(e) => upd({ textColor: e.target.value })} className="h-9 w-14 shrink-0 p-1" disabled={!canEdit} />}
          </div>
        </Field>
        <Field label="Card" htmlFor="fb-card">
          <Select id="fb-card" value={s.card ?? "plain"} onChange={(e) => upd({ card: e.target.value as "plain" })} disabled={!canEdit}>
            <option value="plain">Plain</option>
            <option value="outlined">With an outline</option>
            <option value="shadow">Raised, with a shadow</option>
          </Select>
        </Field>
        <Field label="Corners" htmlFor="fb-corners">
          <Select id="fb-corners" value={s.corners ?? "soft"} onChange={(e) => upd({ corners: e.target.value as "soft" })} disabled={!canEdit}>
            <option value="square">Square</option>
            <option value="soft">Slightly rounded</option>
            <option value="round">Round</option>
          </Select>
        </Field>
        <Field label="Answer boxes" htmlFor="fb-fields">
          <Select id="fb-fields" value={s.fieldStyle ?? "outline"} onChange={(e) => upd({ fieldStyle: e.target.value as "outline" })} disabled={!canEdit}>
            <option value="outline">Outlined</option>
            <option value="filled">Filled</option>
            <option value="underline">Underlined</option>
          </Select>
        </Field>
        <Field label="Font" htmlFor="fb-font">
          <Select id="fb-font" value={s.font ?? "site"} onChange={(e) => upd({ font: e.target.value as "site" })} disabled={!canEdit}>
            <option value="site">Same as my website</option>
            <option value="system">Clean sans-serif</option>
            <option value="serif">Classic serif</option>
          </Select>
        </Field>
        <Field label="Text size" htmlFor="fb-size">
          <Select id="fb-size" value={s.textSize ?? "medium"} onChange={(e) => upd({ textSize: e.target.value as "medium" })} disabled={!canEdit}>
            <option value="small">Small</option>
            <option value="medium">Medium</option>
            <option value="large">Large</option>
          </Select>
        </Field>
        <Field label="Spacing" htmlFor="fb-density">
          <Select id="fb-density" value={s.density ?? "comfortable"} onChange={(e) => upd({ density: e.target.value as "comfortable" })} disabled={!canEdit}>
            <option value="compact">Tight</option>
            <option value="comfortable">Comfortable</option>
            <option value="roomy">Roomy</option>
          </Select>
        </Field>
      </div>
      {canEdit && (
        <Button type="button" size="sm" variant="ghost" onClick={() => upd({ ...FORM_PRESETS[0].design, font: "site", accentColor: "" })}>
          <RotateCcw /> Reset the design
        </Button>
      )}
    </div>
  );
}
