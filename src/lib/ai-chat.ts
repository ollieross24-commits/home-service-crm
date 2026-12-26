/** A change the assistant wants to make. Nothing happens until the person approves it. */
export type ChatCard = {
  id: string;
  tool: string;
  /** Exactly what will be done. Worked out on the server, so what's approved is what's shown. */
  args: Record<string, unknown>;
  title: string;
  /** The button that does it, like "Send text". */
  action: string;
  lines: { label: string; value: string }[];
  state: "waiting" | "working" | "done" | "failed" | "declined";
  /** How it went. */
  note?: string;
  href?: string;
  /** The business it happens in, when the main AI made it. */
  business?: { id: string; name: string };
};
export type ChatItem = { id: string; from: "me" | "ai"; text: string; at: string; card?: ChatCard };

/** Something an account's main AI was asked to remember. */
export type MainNote = { id: string; body: string; at: string };
export const MAIN_NOTES_MAX = 40;
/** Which AI somebody is talking to: the one of the business they have open, or their account's main one. */
export type Who = "business" | "main";

export const CHAT_MAX = 1000;
/** Longer conversations drop their oldest messages. */
export const CHAT_KEEP = 40;

/** Questions to start with, by what the business does. */
export function starters(kind: "exterior_cleaning" | "vending" | "agency"): string[] {
  if (kind === "agency") return ["Who should I call first today?", "How did the last 7 days of calling go?", "What's in my pipeline?"];
  if (kind === "vending") return ["Which machines need a visit?", "What are my open tasks?", "Which products are running low?"];
  return ["What's on today?", "Who owes me money?", "How is this month going?", "Which leads haven't heard from us?"];
}

/** Questions for the main AI, which knows every business of the account. */
export const mainStarters = ["How are all my businesses doing this month?", "What needs me today, in every business?", "What does each AI still need to learn?"];
