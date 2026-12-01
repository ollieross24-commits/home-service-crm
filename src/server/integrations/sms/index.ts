import "server-only";
import type { SmsProvider } from "./types";
import { quoProvider } from "./quo";

let override: SmsProvider | null = null;

export function smsProvider(): SmsProvider {
  return override ?? quoProvider;
}

export function setSmsProviderForTests(p: SmsProvider | null) {
  override = p;
}

export function smsStatus() {
  const p = smsProvider();
  return { provider: p.name, connected: p.isConfigured(), webhookSecret: Boolean(process.env.QUO_WEBHOOK_SECRET) };
}

export type { SmsProvider, SmsEvent, SmsSendInput } from "./types";
