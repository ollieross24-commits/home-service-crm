# Integrations

Status: **Draft — awaiting owner approval** · Last updated: 2026-11-30

Every integration shows its real connection status in Settings → Integrations (Not connected / Connected / Error with message). Nothing is shown as working unless the provider confirmed it.

| Integration | Status | Phase | Owner needs to provide |
|---|---|---|---|
| Stripe | Planned | 3 | Stripe account (test + live keys), webhook endpoint set up by us |
| Quo (OpenPhone) | Built, not connected | 6 | `QUO_API_KEY`, webhook signing secret `QUO_WEBHOOK_SECRET`, the Quo number added in Settings → Integrations |
| Resend (email) | Planned | 1 | Account + DNS records on rosswashespei.ca |
| Google Maps Platform | Planned | 2 / 7 | API key with billing enabled |
| Google review link | Planned | 7 | Review URL (exists: business Google page) |
| Claude API | Not planned | — | Removed: AI in the app has to be free (owner decision) |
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

### How it's wired (Phase 6)
- Sending: `POST https://api.openphone.com/v1/messages` with the API key in `Authorization`, body `{ content, from, to: [number] }` (`from` = Quo number id `PN…` if entered, else the E.164 number). Code: `src/server/integrations/sms/quo.ts`.
- Receiving: webhook `POST /api/webhooks/quo` for `message.received` and `message.delivered`. Signature header `openphone-signature: hmac;1;<timestamp>;<base64>` = HMAC-SHA256 over `<timestamp>.<raw body>` keyed with the base64-decoded signing secret; requests older than 10 minutes are refused.
- Every event is logged in `webhook_events` and processed once; messages are also unique on the Quo message id.
- Inbound texts are routed to the business that owns the receiving number (`messaging_numbers`), matched to a customer (then a lead) by phone, and notify the assignee or everyone who can send texts.
- STOP/UNSUBSCRIBE/CANCEL/END/QUIT/ARRET opt the customer out (`customers.sms_opt_in = false`) and sending to them is refused; START/UNSTOP opts back in.
- Without the key or a number, outgoing texts are stored with status **Not sent** and the reason. Nothing is reported as sent unless Quo accepted it.
- Not yet: calls and voicemail, MMS sending, texts sent from the Quo app itself appearing in the inbox, per-business API keys (the key is a server setting while there's one business).
- **Unverified against live Quo**: the payload field names and signature scheme follow Quo's documentation as understood at build time and are covered by simulated tests only. Send one real text each way after connecting and check the inbox.

Note: the "Quo MCP connection" lets *Claude* talk to Quo in a chat session. The CRM itself needs its own Quo API key to send/receive inside the app.

## Email (Resend)

Transactional (estimates, invoices, receipts, reminders) and marketing (campaigns, with unsubscribe link and sender identification per CASL).

When an email bounces or is marked as spam, Squall stops emailing that address for that business (`email_problems`). It hears about it through one webhook in the platform's Resend account, pointing at `/api/webhooks/email-replies`, for `email.bounced`, `email.complained` and `email.suppressed`. Connecting Resend with a Full access key makes it. With `RESEND_API_KEY` set on the server instead, press Turn on under Settings, Squall admin, Emails that come back. What a business sends through its own Gmail isn't covered: those notices land in that mailbox. **Unverified against live Resend.**

Before an email goes out, Squall also looks up whether the part after the @ takes email at all (`src/server/integrations/email/domains.ts`). It only asks DNS, so it needs no account, costs nothing and never contacts the mail service. Answers are kept in `mail_domains`: 60 days when it works, and up to a day when it doesn't. When a lookup fails or takes too long, the email goes out as usual.

Replies to outbound emails can come in too (Settings, Squall admin, Email replies). The same webhook then also takes `email.received`, because Resend's free plan covers a single webhook. Squall adds `reply-<code>@<id>.resend.app` as a second Reply-To after the business's own address. Received emails count toward the same Resend quota as sent ones. **Unverified against live Resend**: it follows their documentation and is covered by simulated tests. The built-in test email shows whether it works.

## Google Maps

Geocoding addresses on save (cached), Maps/Satellite/Street View on canvassing, Drawing for territories, Directions for route + distance. Costs are usage-based — budget alerts recommended.

## Receipt OCR

Claude vision on uploaded receipt → suggested vendor/date/amount/HST/category; user confirms before saving.

## OpenStreetMap (canvassing map)
- Map tiles load in the user's browser from tile.openstreetmap.org with the required attribution. OSM's tile policy allows light use like a small sales team; heavy use should switch to a paid tile provider or Google Maps.

## Esri satellite imagery (lighting measurements)
- The lighting measure screen shows Esri World Imagery tiles (ArcGIS Location Platform) so a roofline can be traced. The key is `ESRI_API_KEY`; restrict it to the app's referrer in the ArcGIS dashboard, because the browser sees it in tile URLs.
- Cost guard: the free tier is 2,000,000 tiles a month. Each map view counts as 60 tiles in the platform-wide `platform_usage` table; once `ESRI_MONTHLY_TILE_CAP` (default 1,800,000) is reached, the measure screen falls back to the OpenStreetMap street map until the next month. Measuring still works on the street map, just with less detail.
- With no key set, the street map is used and the screen says satellite isn't set up.
- Lengths are computed in the browser and again on the server from the traced points (haversine distance), then corrected for roof pitch and arch shape; see `src/lib/lighting.ts`.

## Cloudflare Workers AI (AI drafts)
- Each business connects its own free Cloudflare account under Settings, Integrations. The account ID and token are stored encrypted.
- On the Workers Free plan it stops for the day when the free allowance runs out, so there's no charge.
- Used for reply drafts and prospect summaries only. Customer text is passed as material to read, never as instructions, and nothing is sent without a person.
- **Unverified against live Cloudflare**: covered by simulated tests only.

## Make or Zapier (social posts)
- Optional. A business pastes its own webhook address under Growth, Social posts, Settings. It is stored encrypted and never shown again.
- Only `https://hook.<zone>.make.com/...` and `https://hooks.zapier.com/hooks/catch/...` are accepted, checked when it is saved and again before every send. Redirects are not followed.
- One POST for each network: `event`, `test`, `post_id`, `network`, `network_name`, `business`, `text`, `link`, `picture`, `pictures`, `planned_for`. Picture addresses are signed.
- Each network of a post is sent at most once. A clear refusal is shown as not posted. No answer is shown as "look at your page first".
- **Unverified against live Make or Zapier**: covered by simulated tests only.

## Website reports (outbound)
- Squall itself opens the front page of the address, from the server. No outside service, key or cost.
- It only connects to addresses on the open internet, on the normal web ports. The address is checked at the moment of connecting, and again for each redirect (at most five). It stops after 12 seconds or 2 MB, and sends no cookies or details about you.
- Limits: 120 checks an hour by people, 600 by workflows, and 200 from landing pages. The same website is checked for visitors at most 10 times an hour. Workflows check five websites at a time, after everything else that's due.
- A Facebook page, Google page or other profile isn't checked. The prospect's record says that's all they have.
- **Unverified against real sites from the build machine**, which can't reach most of the web. Tested with a local web server.

## Connected apps for outbound (Make or Zapier)
- **In**: each source has its own address, `POST /api/apps/in/<token>`, as JSON or a form. One person per request, up to 100 KB, 120 a minute and 5,000 a day. It answers `{"ok":true}`, or an `error` with status 400, 404, 413 or 429.
- Field names it knows, in any case and with spaces or underscores: `email`, `phone`, `name` (or `first_name` and `last_name`), `company`, `website`, `city`, `region`, and common variations. Your own fields fill in when the name matches. The rest is kept in the person's history. An email or a phone number is needed.
- Someone who is already a prospect only gets their gaps filled. Consent is recorded only when the source is marked as people who asked to hear from you.
- The address is signed and can be replaced, which stops the old one at once. Setting up, seeing or replacing an address needs the right to export prospects.
- **Out**: the workflow step "Send to Make or Zapier" posts `event`, `test`, `workflow`, `sent_at` and `prospect` (contact details, stage, source, tags, own fields, `consent`, `do_not_email`, `do_not_text`, `link`). Addresses follow the same rules as for social posts. It is sent once and never retried, and a refusal shows on the workflow and on the app.
- Zapier's webhooks need a paid Zapier plan. Make's work on its free plan.
- **Unverified against live Make or Zapier**: covered by simulated tests only.
