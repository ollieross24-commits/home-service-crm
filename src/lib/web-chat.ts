/** The chat bubble a business puts on its own website. Shared by the settings page, the chat window and the server. */
export type WebChatSettings = {
  enabled?: boolean;
  title?: string;
  /** First words in the window while the business is open. */
  greeting?: string;
  /** The same, outside business hours. */
  away?: string;
  color?: string;
  side?: "right" | "left";
};

export const DEFAULT_WEB_CHAT = {
  enabled: false,
  title: "Chat with us",
  greeting: "Hi, how can we help? Leave your message and we'll answer here.",
  away: "We're closed right now. Leave your message and we'll get back to you when we open.",
  color: "#0f6b6b",
  side: "right" as const,
};

export function resolveWebChat(s: WebChatSettings | null | undefined): Required<WebChatSettings> {
  return {
    enabled: s?.enabled === true,
    title: s?.title?.trim() || DEFAULT_WEB_CHAT.title,
    greeting: s?.greeting?.trim() || DEFAULT_WEB_CHAT.greeting,
    away: s?.away?.trim() || DEFAULT_WEB_CHAT.away,
    color: /^#[0-9a-f]{6}$/i.test(s?.color ?? "") ? s!.color! : DEFAULT_WEB_CHAT.color,
    side: s?.side === "left" ? "left" : "right",
  };
}

/** How long after their window last checked in a visitor still counts as being there. */
export const VISITOR_HERE_MS = 45_000;

export const MAX_CHAT_LENGTH = 1500;

export type ChatLine = { id: string; mine: boolean; body: string; at: string };

/** Whether the visitor still had their window open a moment ago. */
export const visitorIsHere = (seenAt: Date | null, now = Date.now()) => !!seenAt && now - seenAt.getTime() < VISITOR_HERE_MS;
