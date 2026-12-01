# Implementation Roadmap

Status: **Draft — awaiting owner approval** · Last updated: 2026-11-30

Each phase ends with its workflows tested end-to-end. Before each phase starts, a short brief is posted: what, why, DB changes, integrations, risks, test plan.

## Phase 0 — Setup (blocked on GitHub repo)
- GitHub repo, CI (lint, typecheck, unit, db tests, e2e)
- Local Supabase + Next.js + Inngest dev
- **Start now in parallel (owner):** Quo API key, Stripe account in test mode, Resend + verify `rosswashespei.ca` domain, Google Maps API key, Anthropic API key. Not needed until their phases.

## Phase 1 — Foundation
Auth (login, reset, invite), organizations, memberships, roles & permissions, RLS on everything, audit log, domain event outbox + Inngest, app shell (grouped collapsible nav, global search, notifications bell, quick-create), design system, light/dark, company settings (hours, holidays, tax rates, branding), email provider.
**Done when:** permission and tenant-isolation tests pass; an invited user can log in with the right role.

## Phase 2 — Core CRM
Price book → customers (addresses, tags, custom fields, merge, archive) → leads (kanban/table/funnel, CSV import/export, duplicates, conversion) → estimates (builder, public page, e-signature, accept, self-book) → jobs (statuses, checklist, photos, history) → calendar (day/week/month/crew, drag-drop, conflicts, unscheduled, print sheets) → field PWA basics → dashboard v1 (real metrics only).
**Workflow test:** Lead → estimate → accept → book → assign → complete.

## Phase 3 — Money & bookkeeping
Invoices, Stripe (Checkout/Payment Element, saved cards, refunds, disputes, webhooks), payment records, expenses + receipts, ledger auto-posting, HST report, P&L, bank CSV reconciliation, profit dashboard, financial reports & exports.
**Workflow test:** Complete → invoice → pay (incl. failed, partial, duplicate webhook, partial refund) → ledger balances.

## Phase 4 — Recurring revenue
Service plans, agreement templates, signing, visit generation, renewals & reminders, plan analytics (ARR, renewals 60d, mix).
**Workflow test:** Plan → sign → visits generated (re-run safe) → complete → bill → renew.

## Phase 5 — Team & payroll
5a: directory, employee onboarding (province selection, TD1, SIN), availability, shifts, time clock with breaks, pay rates with history, commissions, leaderboards.
5b: Canadian payroll engine (federal + PEI rule set by effective date), pay runs, review/approve, deductions, vacation and stat pay, employer contributions, remittance tracking, pay stubs (PDF), mark paid, CSV export, T4 data and export.
**Workflow test:** Clock in → jobs → earnings → deductions → approve → pay → remittance owed → history. A rate change doesn't alter past stubs. Results match CRA PDOC for hourly, commission and mixed test employees.

## Phase 6 — Communications
Quo integration (send, inbound webhook, delivery status, calls log), unified inbox (SMS, email, team chat, calls), customer/job linking, quick replies, internal notes, consent tracking, notifications.
**Workflow test:** Customer texts → inbox → linked → reply → logged.

## Phase 7 — Growth
Canvassing map (pins, statuses, territories, scripts, leaderboards, foreground location), quote forms (embeddable), QR codes, referrals, review-link requests, segments & campaigns with CASL checks + unsubscribe, automation builder with templates/history/retries, onboarding checklist.
**Workflow tests:** door-to-door → sale → job → commission; segment → campaign → approve → send → attribution.

## Phase 8 — Integrations API
REST API + API keys + docs, advanced reports (Excel/JSON exports). **No AI features inside the app** — removed at the owner's request (Dec 2026).

## Phase 9 — Production readiness
Security review, performance, Sentry, backups + restore drill, optional RevDek data import, docs, final QA, deploy to production.

## Phase 10 — Vending & kiosks (owner request, Dec 2026) — built
Open sign-up with industry choice; locations/hosts with splits; machines, slots, products, warehouse stock; restock visits and forecasting; routes with load lists; QR problem reports; card/rental revenue and CSV import; host payouts; machine sales; vending profit. See docs/VENDING.md.

## Order changes vs. the brief
- Event outbox + job runner and email moved into Phase 1 — everything downstream depends on them.
- Bookkeeping added to Phase 3 (replaces QuickBooks).
- Onboarding checklist moved to Phase 7, once the things it checks exist.
- Meta Lead Ads, Whop, QuickBooks, Twilio removed (owner decisions D3–D7).
