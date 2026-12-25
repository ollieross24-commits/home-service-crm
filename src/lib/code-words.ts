/** Codes whose plain words aren't just the code with the underscores taken out. */
const WORDS: Record<string, string> = {
  etransfer: "e-Transfer",
  biweekly: "Every two weeks",
  semimonthly: "Twice a month",
  pending_signature: "Waiting for signature",
  sms: "Text",
};

/** A stored code as people read it: "in_progress" is "In progress", "etransfer" is "e-Transfer". */
export function codeWords(code: string): string {
  const text = code.replaceAll("_", " ");
  return WORDS[code] ?? text.charAt(0).toUpperCase() + text.slice(1);
}
