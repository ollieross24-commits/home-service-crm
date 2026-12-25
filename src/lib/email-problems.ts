/** What can go wrong with an email after it left, in plain words. Shared by the server and the screens. */

/** bounced: the address doesn't work. spam: they marked it as spam. later: it came back this once, the address may be fine. */
export type ProblemKind = "bounced" | "spam" | "later";
export type EmailProblem = { kind: ProblemKind; reason: string };

const LATER: Record<string, string> = {
  mailboxfull: "Their mailbox is full.",
  messagetoolarge: "The email was too big for their mailbox.",
  contentrejected: "Their mail service didn't accept what's in it.",
  attachmentrejected: "Their mail service didn't accept a file on it.",
};
const REFUSED = "The mail service no longer delivers to this address, because an earlier email came back or was marked as spam.";

/** Reads one of Resend's notices. Null when it isn't about a problem. */
export function problemFrom(ev: { type: string; data?: Record<string, unknown> }): EmailProblem | null {
  if (ev.type === "email.complained") return { kind: "spam", reason: "They marked an email from you as spam." };
  if (ev.type === "email.suppressed") return { kind: "bounced", reason: REFUSED };
  if (ev.type !== "email.bounced") return null;
  const b = (ev.data?.bounce ?? {}) as { type?: unknown; subType?: unknown };
  const sub = String(b.subType ?? "").toLowerCase();
  if (sub.includes("suppress")) return { kind: "bounced", reason: REFUSED };
  if (String(b.type ?? "").toLowerCase() === "permanent") return { kind: "bounced", reason: "The address doesn't take email. It may be misspelled or closed." };
  return { kind: "later", reason: LATER[sub] ?? "Their mail service didn't take it this time." };
}

/** After this many times, trying again needs another address. */
export const MOST_TRIES = 3;
/** What an address that stopped working means for the next email. */
export type AddressProblem = { address: string; /** nowhere: the part after the @ can't get email at all. */ kind: "bounced" | "spam" | "nowhere"; reason: string; at: string; canRetry: boolean };
export const whyNot = (kind: string) => (kind === "spam" ? "Marked an earlier email as spam" : kind === "nowhere" ? "Their address can't get email" : "Emails to this address come back");
