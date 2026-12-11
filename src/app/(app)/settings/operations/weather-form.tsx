"use client";
import { useState, type ChangeEvent } from "react";
import { ActionForm, FormError, SubmitButton } from "@/components/action-form";
import { TextField } from "@/components/form-fields";
import { Button } from "@/components/ui/button";
import { Card, CardBody, CardFooter, CardHeader } from "@/components/ui/card";
import { Switch } from "@/components/ui/switch";
import { industryLabel } from "@/lib/industries";
import { cn } from "@/lib/utils";
import { TRADE_WX_RULES, tradeWxRules, type WxRules, type WxSettings } from "@/lib/weather";
import { rulesWords } from "@/lib/weather-words";
import { saveWeatherAction } from "../actions";

type Key = keyof WxRules;
const KEYS: Key[] = ["rainMm", "windKmh", "coldC"];
const text = (v: number | null | undefined) => (v == null ? "" : String(v));
const fill = (r: WxRules | null): Record<Key, string> => ({ rainMm: text(r?.rainMm), windKmh: text(r?.windKmh), coldC: text(r?.coldC) });
const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const list = (items: string[]) => new Intl.ListFormat("en", { type: "conjunction" }).format(items);

/**
 * Settings → Weather warnings: when the forecast should warn against a day of outside work.
 * The fields start at what the business uses now (its own limit, else its trade's), and a blank field means "never warn about this".
 */
export function WeatherForm({ saved, industries, canEdit }: { saved: WxSettings | undefined; industries: string[]; canEdit: boolean }) {
  const defaults = tradeWxRules(industries);
  const outside = (industries.length ? industries : ["exterior_cleaning"]).filter((i) => TRADE_WX_RULES[i]);
  const [on, setOn] = useState(!saved?.off);
  const [vals, setVals] = useState(() => {
    const now = (k: Key) => (saved?.[k] !== undefined ? saved[k] : (defaults?.[k] ?? null));
    return fill({ rainMm: now("rainMm"), windKmh: now("windKmh"), coldC: now("coldC") });
  });
  const set = (k: Key) => (e: ChangeEvent<HTMLInputElement>) => setVals((v) => ({ ...v, [k]: e.target.value }));
  const atDefaults = KEYS.every((k) => vals[k].trim() === text(defaults?.[k]));

  return (
    <div id="weather" className="scroll-mt-24">
      <ActionForm action={saveWeatherAction}>
        <Card>
          <CardHeader title="Weather warnings" description="When the forecast should warn you off a day of outside work. Forecasts show on the calendar and jobs either way." />
          <CardBody className="space-y-4">
            <FormError />
            <label className="flex items-center gap-3 text-[14px]">
              <Switch checked={on} onCheckedChange={setOn} disabled={!canEdit} />
              Warn me about bad weather
            </label>
            <input type="hidden" name="on" value={on ? "on" : ""} />
            <fieldset disabled={!canEdit} className={cn("grid gap-4 transition-opacity sm:grid-cols-3", !on && "opacity-60")}>
              <legend className="sr-only">Warn at</legend>
              <TextField
                name="rainMm"
                label="Rain or snow (mm)"
                type="number"
                inputMode="decimal"
                min={0.5}
                max={100}
                step="any"
                placeholder="Never"
                value={vals.rainMm}
                onChange={set("rainMm")}
                hint="Due in a visit's hours. Half as much gets a heads-up."
              />
              <TextField
                name="windKmh"
                label="Steady wind (km/h)"
                type="number"
                inputMode="numeric"
                min={10}
                max={150}
                step={1}
                placeholder="Never"
                value={vals.windKmh}
                onChange={set("windKmh")}
                hint="A heads-up from 80% of it."
              />
              <TextField
                name="coldC"
                label="Colder than (°C)"
                type="number"
                min={-40}
                max={20}
                step={1}
                placeholder="Never"
                value={vals.coldC}
                onChange={set("coldC")}
                hint="When the day won't get above it."
              />
            </fieldset>
            <div className="space-y-1 text-[13px] text-muted-foreground">
              <p>{on ? "Leave a field blank to never warn about it. Thunderstorms always warn." : "Warnings are off. These limits are kept for when you turn them back on."}</p>
              {defaults ? (
                <p className="flex flex-wrap items-baseline gap-x-3">
                  <span>
                    Default for {list(outside.map((i) => lower(industryLabel(i))))}: {rulesWords(defaults)}.
                  </span>
                  {canEdit && !atDefaults && (
                    <Button type="button" variant="link" size="sm" className="text-[13px]" onClick={() => setVals(fill(defaults))}>
                      Use the default
                    </Button>
                  )}
                </p>
              ) : (
                <p>Your work is indoors, so nothing warns by default. Set a limit above to get warnings.</p>
              )}
            </div>
          </CardBody>
          {canEdit && (
            <CardFooter>
              <SubmitButton>Save weather settings</SubmitButton>
            </CardFooter>
          )}
        </Card>
      </ActionForm>
    </div>
  );
}
