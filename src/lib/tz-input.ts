import { TZDate } from "@date-fns/tz";
import { format } from "date-fns";

/** "2026-12-03T10:30" interpreted in `tz` → ISO instant. */
export function localInputToIso(value: string, tz: string): string | null {
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/);
  if (!m) return null;
  const d = new TZDate(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]), 0, tz);
  return new Date(d.getTime()).toISOString();
}

/** ISO instant → "yyyy-MM-ddTHH:mm" in `tz` for <input type="datetime-local">. */
export function isoToLocalInput(iso: string | Date | null | undefined, tz: string): string {
  if (!iso) return "";
  return format(new TZDate(new Date(iso).getTime(), tz), "yyyy-MM-dd'T'HH:mm");
}

export function fmtTz(iso: string | Date | null | undefined, tz: string, f: string): string {
  if (!iso) return "";
  return format(new TZDate(new Date(iso).getTime(), tz), f);
}
