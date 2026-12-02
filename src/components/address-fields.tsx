"use client";
import { useState } from "react";
import { SelectField, TextField } from "@/components/form-fields";
import { COUNTRIES, COUNTRY_LIST, isCountry, regionTimezone, type CountryCode } from "@/lib/regions";

export type AddressDefaults = { country?: string | null; province?: string | null; addressLine1?: string | null; addressLine2?: string | null; city?: string | null; postalCode?: string | null };

/**
 * Country first, then the street address. The province/state list, labels and postal format follow the country.
 * Posts: country, province, addressLine1, addressLine2, city, postalCode.
 * `onRegion` lets a parent follow the region (e.g. to suggest a time zone).
 */
export function AddressFields({ defaults = {}, required = true, onRegion }: { defaults?: AddressDefaults; required?: boolean; onRegion?: (country: CountryCode, region: string, timezone?: string) => void }) {
  const [country, setCountry] = useState<CountryCode>(isCountry(defaults.country ?? "") ? (defaults.country as CountryCode) : "CA");
  const c = COUNTRIES[country];
  const [region, setRegion] = useState(c.regions.some((r) => r[0] === defaults.province) ? defaults.province! : country === "CA" ? "PE" : "");

  return (
    <div className="space-y-3">
      <SelectField
        name="country"
        label="Country"
        required={required}
        value={country}
        onChange={(e) => {
          const next = e.target.value as CountryCode;
          setCountry(next);
          const r = next === "CA" ? "PE" : "";
          setRegion(r);
          onRegion?.(next, r, regionTimezone(next, r));
        }}
      >
        {COUNTRY_LIST.map((x) => (
          <option key={x.code} value={x.code}>
            {x.name}
          </option>
        ))}
      </SelectField>
      <TextField name="addressLine1" label="Street address" autoComplete="address-line1" placeholder="123 Main St" required={required} defaultValue={defaults.addressLine1 ?? ""} />
      <TextField name="addressLine2" label="Unit, suite or PO box" autoComplete="address-line2" defaultValue={defaults.addressLine2 ?? ""} />
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <TextField name="city" label="City or town" autoComplete="address-level2" required={required} defaultValue={defaults.city ?? ""} />
        <SelectField
          name="province"
          label={c.regionLabel}
          required={required}
          autoComplete="address-level1"
          value={region}
          onChange={(e) => {
            setRegion(e.target.value);
            onRegion?.(country, e.target.value, regionTimezone(country, e.target.value));
          }}
        >
          {!region && <option value="">Choose…</option>}
          {c.regions.map(([code, name]) => (
            <option key={code} value={code}>
              {name}
            </option>
          ))}
        </SelectField>
      </div>
      <TextField
        key={country}
        name="postalCode"
        label={c.postalLabel}
        autoComplete="postal-code"
        placeholder={c.postalPlaceholder}
        required={required}
        defaultValue={defaults.country === country ? (defaults.postalCode ?? "") : ""}
        className="sm:max-w-[50%]"
        inputMode={country === "US" ? "numeric" : "text"}
      />
    </div>
  );
}
