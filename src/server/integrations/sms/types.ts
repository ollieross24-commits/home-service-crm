export type SmsSendInput = { from: string; fromNumberId?: string | null; to: string; body: string; mediaUrls?: string[]; /** The business's own key, when it connected its own account. */ apiKey?: string | null };
export type SmsSendResult = { providerMessageId: string | null; status: "queued" | "sent" };

/** A provider event reduced to what the inbox needs. */
export type SmsEvent =
  | { kind: "inbound"; eventId: string; providerMessageId: string; from: string; to: string; body: string; media: { url: string; type?: string }[]; at: Date }
  | { kind: "status"; eventId: string; providerMessageId: string; status: "sent" | "delivered" | "failed"; error?: string | null }
  | { kind: "ignored"; eventId: string; type: string };

export interface SmsProvider {
  readonly name: string;
  isConfigured(): boolean;
  send(input: SmsSendInput): Promise<SmsSendResult>;
  /** Verifies the signature and parses the event. Throws on a bad signature. */
  parseWebhook(raw: string, headers: Headers): SmsEvent;
}
