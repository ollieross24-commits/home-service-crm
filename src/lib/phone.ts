/** Last 10 digits of a North American number, used for matching. null if fewer than 10 digits. */
export function normalizePhone(input: string | null | undefined): string | null {
  if (!input) return null;
  const digits = input.replace(/\D/g, "");
  if (digits.length < 10) return null;
  return digits.slice(-10);
}

/** E.164 for NANP numbers (+1XXXXXXXXXX). */
export function toE164(input: string | null | undefined): string | null {
  const n = normalizePhone(input);
  return n ? `+1${n}` : null;
}

export function formatPhone(input: string | null | undefined): string {
  const n = normalizePhone(input);
  if (!n) return input ?? "";
  return `(${n.slice(0, 3)}) ${n.slice(3, 6)}-${n.slice(6)}`;
}
