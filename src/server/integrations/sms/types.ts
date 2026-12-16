export type SmsSendInput = { from: string; fromNumberId?: string | null; to: string; body: string; mediaUrls?: string[]; /** The business's own key, when it connected its own account. */ apiKey?: string | null };
export type SmsSendResult = { providerMessageId: string | null; status: "queued" | "sent" };

/** A provider event reduced to what the inbox needs. */
export type SmsEvent =
  | { kind: "inbound"; eventId: string; providerMessageId: string; from: string; to: string; body: string; media: { url: string; type?: string }[]; at: Date }
  | { kind: "status"; eventId: string; providerMessageId: string; status: "sent" | "delivered" | "failed"; error?: string | null }
  /** A phone call finished. `missed` is a call coming in that nobody on the team answered (it may have left a voicemail). */
  | { kind: "call"; eventId: string; callId: string; direction: "incoming" | "outgoing"; missed: boolean; from: string; to: string; at: Date; voicemail: string | null; /** An AI agent (Quo's Sona) took the call. */ ai: boolean }
  /** A call's transcript or summary landed (they can arrive in either order, after the call). */
  | { kind: "call_text"; eventId: string; callId: string; transcript: string | null; summary: string | null }
  | { kind: "ignored"; eventId: string; type: string };

export interface SmsProvider {
  readonly name: string;
  isConfigured(): boolean;
  send(input: SmsSendInput): Promise<SmsSendResult>;
  /** Verifies the signature and parses the event. Throws on a bad signature. */
  parseWebhook(raw: string, headers: Headers): SmsEvent;
}
