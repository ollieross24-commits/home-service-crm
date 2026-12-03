"use client";
import { useEffect, useId, useRef, useState } from "react";
import { MapPin, Pencil } from "lucide-react";
import { Field } from "@/components/ui/field";
import { Input, Select } from "@/components/ui/input";
import { PROVINCES } from "@/lib/holidays";
import { cn } from "@/lib/utils";
import { searchPlacesAction } from "@/app/(app)/crm-actions";
import type { Place } from "@/server/integrations/geocoding";
import { MapPickerDialog } from "./map-picker";

export type AddressValue = {
  line1: string;
  line2: string;
  city: string;
  province: string;
  postalCode: string;
  lat: number | null;
  lng: number | null;
};

export const emptyAddress = (province = "PE"): AddressValue => ({ line1: "", line2: "", city: "", province, postalCode: "", lat: null, lng: null });

type Names = Partial<Record<keyof AddressValue, string>>;
const DEFAULT_NAMES: Required<Names> = { line1: "line1", line2: "line2", city: "city", province: "province", postalCode: "postalCode", lat: "lat", lng: "lng" };

/**
 * One address box: type and pick a suggestion, or tap "Pick on map". City, province and postal code fill in by
 * themselves and stay editable under "Edit details". With `names`, hidden inputs carry the parts in a plain form.
 */
export function AddressField({
  label = "Street address",
  value: controlled,
  onChange,
  defaultValue,
  names,
  error,
  required,
  autoFocus,
}: {
  label?: string;
  value?: AddressValue;
  onChange?: (v: AddressValue) => void;
  defaultValue?: AddressValue;
  /** Form field names for the parts; pass {} to use line1/line2/city/province/postalCode/lat/lng. Omit when controlled. line2: "" hides the unit box. */
  names?: Names;
  error?: string | string[];
  required?: boolean;
  autoFocus?: boolean;
}) {
  const [inner, setInner] = useState<AddressValue>(defaultValue ?? emptyAddress());
  const v = controlled ?? inner;
  const set = (next: AddressValue) => {
    if (!controlled) setInner(next);
    onChange?.(next);
  };
  const [suggestions, setSuggestions] = useState<Place[]>([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [details, setDetails] = useState(false);
  const [picker, setPicker] = useState(false);
  const req = useRef(0);
  const id = useId();
  const listId = `${id}-list`;
  const n = names ? { ...DEFAULT_NAMES, ...names } : null;

  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => clearTimeout(timer.current ?? undefined), []);

  // Search as they type (never when a value is filled in for them).
  const search = (text: string) => {
    const q = text.trim();
    const rid = ++req.current;
    clearTimeout(timer.current ?? undefined);
    if (q.length < 4) {
      setSuggestions([]);
      setOpen(false);
      return;
    }
    timer.current = setTimeout(async () => {
      const res = await searchPlacesAction(q).catch(() => []);
      if (rid !== req.current) return;
      setSuggestions(res);
      setActive(-1);
      setOpen(res.length > 0);
    }, 280);
  };

  const choose = (p: Place) => {
    req.current++;
    setOpen(false);
    setSuggestions([]);
    set({
      line1: p.line1 ?? v.line1,
      line2: v.line2,
      city: p.city ?? "",
      province: p.province ?? v.province,
      postalCode: p.postalCode ?? "",
      lat: p.lat,
      lng: p.lng,
    });
  };

  // Province alone (the default) isn't worth showing; wait until there's a city or postal code.
  const summary = v.city || v.postalCode ? [v.city, v.province, v.postalCode].filter(Boolean).join(", ") : "";
  const errorText = Array.isArray(error) ? error[0] : error;

  return (
    <div className="space-y-1.5">
      <Field label={label} htmlFor={`${id}-line1`} error={errorText} required={required}>
        <div className="relative">
          <Input
            id={`${id}-line1`}
            name={n?.line1}
            value={v.line1}
            autoFocus={autoFocus}
            autoComplete="off"
            required={required}
            placeholder="Start typing, e.g. 12 Queen St"
            role="combobox"
            aria-expanded={open}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={active >= 0 ? `${listId}-${active}` : undefined}
            aria-invalid={errorText ? true : undefined}
            onChange={(e) => {
              // A typed address no longer matches the old pin.
              set({ ...v, line1: e.target.value, lat: null, lng: null });
              search(e.target.value);
            }}
            onKeyDown={(e) => {
              if (!open || !suggestions.length) return;
              if (e.key === "ArrowDown") {
                e.preventDefault();
                setActive((a) => (a + 1) % suggestions.length);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                setActive((a) => (a <= 0 ? suggestions.length - 1 : a - 1));
              } else if (e.key === "Enter" && active >= 0) {
                e.preventDefault();
                choose(suggestions[active]);
              } else if (e.key === "Escape") setOpen(false);
            }}
            onBlur={() => setTimeout(() => setOpen(false), 150)}
          />
          {open && (
            <ul id={listId} role="listbox" className="absolute inset-x-0 top-full z-50 mt-1 overflow-hidden rounded-lg border border-border bg-surface py-1 shadow-[var(--shadow-lg)]">
              {suggestions.map((p, i) => (
                <li
                  key={`${p.lat},${p.lng},${i}`}
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  onMouseDown={(e) => {
                    e.preventDefault();
                    choose(p);
                  }}
                  className={cn("flex cursor-pointer items-start gap-2 px-3 py-2 text-[13.5px]", i === active ? "bg-primary-soft" : "hover:bg-surface-2")}
                >
                  <MapPin className="mt-0.5 size-4 shrink-0 text-muted-foreground" aria-hidden />
                  {p.label}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Field>

      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px]">
        <button type="button" onClick={() => setPicker(true)} className="inline-flex items-center gap-1 font-medium text-primary hover:underline">
          <MapPin className="size-3.5" aria-hidden /> Pick on map
        </button>
        <button type="button" onClick={() => setDetails((d) => !d)} aria-expanded={details} className="inline-flex items-center gap-1 text-muted-foreground hover:text-foreground">
          <Pencil className="size-3" aria-hidden /> {details ? "Hide details" : summary ? `${summary} · Edit` : n?.line2 === "" ? "City, postal code" : "Unit, city, postal code"}
        </button>
        {v.lat !== null && <span className="text-success">On the map ✓</span>}
      </div>

      <div className={cn("grid gap-3 pt-1 sm:grid-cols-2", !details && "hidden")}>
        {n?.line2 !== "" && (
          <Field label="Unit" htmlFor={`${id}-line2`}>
            <Input id={`${id}-line2`} name={n?.line2} value={v.line2} onChange={(e) => set({ ...v, line2: e.target.value })} placeholder="Apt, suite…" />
          </Field>
        )}
        <Field label="City" htmlFor={`${id}-city`}>
          <Input id={`${id}-city`} name={n?.city} value={v.city} onChange={(e) => set({ ...v, city: e.target.value })} />
        </Field>
        <Field label="Province" htmlFor={`${id}-prov`}>
          <Select id={`${id}-prov`} name={n?.province} value={v.province} onChange={(e) => set({ ...v, province: e.target.value })}>
            {PROVINCES.map((p) => (
              <option key={p.code} value={p.code}>
                {p.name}
              </option>
            ))}
          </Select>
        </Field>
        <Field label="Postal code" htmlFor={`${id}-postal`}>
          <Input id={`${id}-postal`} name={n?.postalCode} value={v.postalCode} onChange={(e) => set({ ...v, postalCode: e.target.value })} />
        </Field>
      </div>
      {n && (
        <>
          <input type="hidden" name={n.lat} value={v.lat ?? ""} />
          <input type="hidden" name={n.lng} value={v.lng ?? ""} />
        </>
      )}

      <MapPickerDialog
        open={picker}
        onOpenChange={setPicker}
        start={v.lat !== null && v.lng !== null ? { lat: v.lat, lng: v.lng } : null}
        onPick={(p) => {
          req.current++;
          set({
            line1: p.line1 ?? v.line1,
            line2: v.line2,
            city: p.city ?? v.city,
            province: p.province ?? v.province,
            postalCode: p.postalCode ?? v.postalCode,
            lat: p.lat,
            lng: p.lng,
          });
        }}
      />
    </div>
  );
}
