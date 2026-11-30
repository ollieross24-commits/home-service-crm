# Integrations

Status: **Draft — awaiting owner approval** · Last updated: 2026-11-30

Every integration shows its real connection status in Settings → Integrations (Not connected / Connected / Error with message). Nothing is shown as working unless the provider confirmed it.

| Integration | Status | Phase | Owner needs to provide |
|---|---|---|---|
| Stripe | Planned | 3 | Stripe account (test + live keys), webhook endpoint set up by us |
| Quo (OpenPhone) | Planned | 6 | Quo API key (Workspace settings → API), which phone number(s) |
| Resend (email) | Planned | 1 | Account + DNS records on rosswashespei.ca |
| Google Maps Platform | Planned | 2 / 7 | API key with billing enabled |
| Google review link | Planned | 7 | Review URL (exists: business Google page) |
| Claude API | Planned | 8 | Anthropic API key |
| Sentry | Planned | 9 | Optional |
| Meta Lead Ads | Deferred | — | — |
| QuickBooks | Removed | — | Replaced by built-in bookkeeping |
| Whop | Removed | — | See below |
| Twilio | Deferred | — | Adapter interface exists for later |

## Payments — why Stripe direct

- **Stripe direct account** (your own keys) is the simplest to connect: no Connect onboarding, no platform account, no platform fee logic. Supports Checkout/Payment Element, saved cards (SetupIntent with recorded customer consent), refunds, disputes, signed webhooks, CAD.
- **Stripe Connect** is only needed if other businesses use the software later; the `PaymentProvider` interface lets us add it without changing invoicing.
- **Whop** is built for selling digital products/memberships to creators' audiences. It isn't designed for invoicing local service customers, and its refund/dispute/saved-card model doesn't map to service invoices. Dropped.
- Rules: never store card data; never trust the browser's "paid" — only webhook-confirmed `payment_intent.succeeded`/`charge.refunded`; verify signatures; dedupe on event id.

## Quo (OpenPhone)

- Public REST API: send messages from a Quo number, list messages/calls/contacts, and webhooks (message received/delivered, call completed, call summary/transcript where plan supports).
- Benefit: your Quo number is already carrier-registered, removing the biggest SMS risk.
- To verify during Phase 6: rate limits, MMS support via API, delivery-status webhooks, whether messages sent from the Quo app appear via webhook (so the inbox stays complete), and plan tier requirements.
- Inbound webhook signature verification; messages deduped on Quo message id.
- Consent: SMS marketing only to contacts with recorded consent (CASL); transactional messages (appointment reminders, invoices) allowed under existing business relationship. STOP handling honoured.

Note: the "Quo MCP connection" lets *Claude* talk to Quo in a chat session. The CRM itself needs its own Quo API key to send/receive inside the app.

## Email (Resend)

Transactional (estimates, invoices, receipts, reminders) and marketing (campaigns, with unsubscribe link and sender identification per CASL). Bounce/complaint webhooks suppress addresses.

## Google Maps

Geocoding addresses on save (cached), Maps/Satellite/Street View on canvassing, Drawing for territories, Directions for route + distance. Costs are usage-based — budget alerts recommended.

## Receipt OCR

Claude vision on uploaded receipt → suggested vendor/date/amount/HST/category; user confirms before saving.
