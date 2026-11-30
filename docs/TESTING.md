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

## Latest results (2026-11-30)
- Vitest: 21 passed (tenancy ×7, team ×7, permissions ×4, holidays ×3).
- Playwright desktop: 8 passed (first-run setup, setup closed, settings + validation, invite → accept → limited access, notification + deactivation, password reset, wrong password, search).
