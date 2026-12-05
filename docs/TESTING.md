# Testing

Status: **Draft** · Last updated: 2026-11-30

A module is **complete only when its workflows pass tests** — not when its page renders.

| Layer | Tool | Covers |
|---|---|---|
| Unit | Vitest | money/tax math, recurrence, payroll calc, financial metric formulas, permission resolution |
| Integration | Vitest + real local Postgres | domain commands end-to-end incl. events and ledger posting |
| Database | pgTAP | RLS on every table (cross-org denied), constraints (no double-booking, unique visits, balanced journals) |
| API | Vitest + HTTP | auth, scopes, validation, idempotency |
| Webhooks | Vitest with signed fixtures | Stripe & Quo: valid/invalid signature, duplicate delivery, out-of-order events |
| E2E | Playwright (desktop + mobile viewports) | the 6 critical workflows |

## Required scenarios
Failed payment · duplicate webhook · partial payment · partial refund · dispute · cancelled job · rescheduled job · employee deactivated mid-period · pay-rate change mid-period · recurring generation re-run · plan cancelled with future visits · double-booking attempt · holiday booking attempt · consent missing for campaign · AI attempts action without permission.

## Checklist statuses
Not started → In progress → Implemented → Tested → Verified (only after the test run is recorded in CHANGELOG).

## How to run

```bash
npm test            # unit + integration (uses database crm_test)
npm run e2e         # browser tests (uses database crm_e2e, starts the app on :3100)
```

## Latest results (2026-12-01, subscriptions, Connect, forms)

### 2026-12-05 — Trades: lighting, bins, detailing
- Vitest: 203 passed — adds lighting math (roof pitch, hips, arches, trees, pricing, rounding), satellite tile cap, measurements to estimates, photo mockups (bulb spacing, colours, patterns, only shown through the quote's own link), installs and takedowns (season sync, storage carried forward, takedown jobs made once, permanent warranties), bin pickup schedules (day names, every-other-week, holiday moves, GeoJSON/CSV/ICS imports, zone matching by outline then street), detailing (size prices with step-up, condition extras, size guessed from make and model, vehicle quotes), multi-trade sign-up and the secondary plan.
- Playwright desktop: 41 passed — adds a lighting business tracing a roofline into a quote, a photo mockup shown on the online quote, the installs page, a bins business importing a street list and booking a clean, and a detailing business pricing by size and quoting a truck.

- Vitest: 146 passed — adds billing/Connect (5): trial and paywall rules, subscribe keeps trial, webhooks activate/past-due/cancel once, cross-business protection, owners only, exempt untouched, card payments routed to the connected account and wrong-account events ignored, account.updated; forms (4): field mapping, notes, source/UTM, consent, validation, label matching, honeypot, rate limit, inactive forms, permissions, isolation.
- Playwright desktop: 25 passed — adds building a form and submitting it through the embed script on an outside page, a plain HTML form post (303 to thank-you), framing headers, and the payments & subscription settings page.

## Results with vending + open sign-up
- Vitest: 137 passed — adds vending (9): setup and machine codes, sales from counts with stock deduction and HST-split cash posting, forecast and load list, QR reports (refund needs contact, alerts, auto-resolve on restock), host payout math/once-only posting/overlap, rental CSV import with bad rows, selling a machine with margin, tenant isolation and permissions, switching vending on for an existing business. Plus regression checks for list totals computed in subqueries.
- Playwright desktop: 23 passed — adds signing up a separate vending business (can't see the other business's customers), product/location/machine/slots setup, two restock visits with cash, public QR sell-out report, route from the restock board, host payout calculated and paid, profit report and printable sticker.

## Results at Phase 7 part 3
- Vitest: 128 passed — adds canvassing (5): default statuses, drop/visit/history, lead from a door once with Door Knock source, leaderboard counts, permissions (others' doors, territories), location sharing visibility/freshness/stop, tenant isolation.
- Playwright desktop: 22 passed — adds logging the door at a simulated GPS position, opening it from the map, creating a lead from it and seeing the leaderboard. (Map tiles don't load in the test sandbox; the map itself and markers do.)

## Results at Phase 7 part 2
- Vitest: 123 passed — adds marketing (6): CASL audience (express, implied within 2 years, no consent, opted out, no address; texting STOP doesn't unsubscribe email), segment filters, audience frozen at launch and late opt-outs skipped, STOP line, email recorded as not sent with unsubscribe link, empty audience blocked, schedule then stop, signed unsubscribe tokens (tampering rejected) and consent removal, merge with shared campaign.
- Playwright desktop: 21 passed — adds building an email campaign with a live audience count, sending through the cron endpoint (recorded as not sent), and unsubscribing from the emailed link.

## Results at Phase 7 part 1
- Vitest: 117 passed — adds automations (5): reminder planned once per start time and re-planned when the job moves, review request rules (link required, once per 6 months, STOP line), overdue reminder skipped once paid, switching off cancels waiting runs, undeliverable texts recorded as failed, staff-entered leads get no auto-reply; quote form (4): lead with QR source and consent carried to customer, contact required, honeypot, rate limit, instant reply.
- Playwright desktop: 20 passed — adds visitor submits the quote form from the QR link (validation, services, consent) → lead with QR source; QR code shown in settings; switch on an automation and change its timing.

## Results at Phase 6 part 2
- Vitest: 108 passed — adds texting an estimate (not marked sent unless Quo accepted it) and notifications (4): lead alert goes to others but not the creator, in-app off and email copy preferences (email copy recorded as not sent while email is disconnected), processed once, time-off request/decision alerts, stale events skipped, unknown types rejected.
- Playwright desktop: 19 passed — the team chat test now also saves notification settings as a technician and checks only permitted alerts are offered.

## Results at Phase 6 part 1
- Vitest: 103 passed — adds inbox (9): Quo signature (tampering, wrong key, stale timestamp), event parsing, not-sent when disconnected, send + threaded reply + customer match + notification, delivery status and duplicate webhooks, STOP/START consent, unknown numbers and cross-business isolation, assignment and permission enforcement, team chat (mentions, DMs privacy, unread).
- Playwright desktop: 19 passed — adds: add Quo number → text a customer from their profile (stored as "Not sent" with reason) → bad signature rejected → signed inbound webhook arrives once → unread filter clears → saved reply → STOP disables the composer → close; team chat @mention notification and DM between owner and technician.
- No live Quo account in this environment.

## Results at end of Phase 5
- Vitest: 94 passed — adds payroll engine (5: CPP/EI/tax against a hand calculation, yearly maximums, CPP2 band, exemptions, basic-amount phase-down and vacation steps) and payroll integration (6: time clock and breaks, overlapping entries, SIN validation/encryption/access, rate history and backdating, full cycle through books/remittance/T4, YTD CPP maximum).
- Playwright desktop: 17 passed — adds: SIN and hourly rate on the team page → manual time entry → pay run blocked without verified rates → enter and verify CA and PE rate sets (verification refused until confirmed) → recalculate ($208 gross) → approve (time locked, books balanced) → record e-Transfer payment → remittance due → employee stub. Invitation acceptance now checks the province is stored.
- Payroll formulas are tested with made-up round rates, not CRA figures. Matching PDOC for real figures is still to do (docs/PAYROLL.md).

## Earlier results (end of Phase 4)
- Vitest: 83 passed — adds plan schedule math (6) and plan lifecycle (9): pricing, agreement rendering/signing/immutability, visit job generation exactly once (including concurrent runs), visit completion → invoice, cancellation, reminders, auto-renew once, expiry, up-front billing, analytics, custom intervals.
- Playwright desktop: 16 passed — adds: build plan → send (email not connected) → customer signs online → visits created → daily run creates first visit job (and rejects unauthenticated calls) → ARR on plans dashboard.
- Not tested against live Stripe (no account connected in this environment). Webhook handling is tested with real signature verification from the Stripe SDK and normalized events.
