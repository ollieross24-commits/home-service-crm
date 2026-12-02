import "server-only";
import { addressErrors, normalizePostal } from "@/lib/regions";

/** Reads and checks the address fields posted by <AddressFields>. */
export function readAddress(o: Record<string, unknown>) {
  const s = (k: string) => String(o[k] ?? "").trim();
  const a = { country: s("country") || "CA", region: s("province"), line1: s("addressLine1"), city: s("city"), postalCode: s("postalCode") };
  const errors = addressErrors(a);
  const fieldErrors = Object.fromEntries(Object.entries(errors).map(([k, v]) => [k, [v]]));
  return {
    ok: Object.keys(errors).length === 0,
    fieldErrors,
    value: {
      country: a.country as "CA" | "US",
      province: a.region,
      addressLine1: a.line1,
      addressLine2: s("addressLine2"),
      city: a.city,
      postalCode: normalizePostal(a.country, a.postalCode),
    },
  };
}
