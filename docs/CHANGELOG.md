# Changelog

## 2026-12-01 — Phase 3: Money
- Invoices: from jobs or manual, draft → issue (posts to books) → email (honest status) / copy link, reminders, void with reversal; customer pay page with tip options and save-card consent; payment instructions setting.
- Payments: cash/e-Transfer/cheque/other recorded with tips and overpayment protection; Stripe checkout behind a provider interface; verified, idempotent webhooks (payments, failures, refunds, disputes); refunds with proportional HST; payments list.
- Built-in bookkeeping (see docs/ACCOUNTING.md): chart of accounts, automatic double-entry postings, balanced-entry database check, P&L, GST/HST return figures, balance sheet, cash flow, receivables aging, journal + CSV export.
- Expenses with receipt photos/PDFs, categories (custom categories get their own account), HST input tax credits, corrections by reversal.
- File storage (local disk or any S3-compatible bucket) with content-type sniffing; job before/after photos from the phone camera.
- Reports: monthly revenue, top customers, crew performance, sales performance, lead sources, retention, expenses by category, invoices — CSV and JSON export.
- Dashboard money card (collected, expenses, net profit, owed, last payment); customer balance and total paid.
- Tests: 68 unit/integration, 15 end-to-end — all passing.

## 2026-11-30 — Phase 2: Core CRM
- Price book, custom fields, lead sources, pipeline stages, checklists, job indicators, crews.
- Customers: list/search/filter/sort/paginate, CSV export, profile (stats, jobs, estimates, notes, tasks, addresses, consent), duplicate detection, merge, archive.
- Leads: board (drag & drop), table, funnel + conversion by source, CSV import (header mapping, duplicate skip, per-row errors) and export, conversion to customer.
- Estimates: builder with optional add-ons/discounts/HST, customer page with live totals, drawn signature + document fingerprint, online self-booking with capacity check, decline, staff acceptance, duplicate; accepted estimates create jobs and convert leads.
- Jobs: create/edit, schedule/reschedule/unschedule with business-hours/holiday rules and override, database-enforced no double-booking, statuses with history and GPS, checklists, printable job sheets.
- Calendar: week, day-by-person, month, revenue views; drag & drop; unscheduled panel; route links.
- My day (mobile) for technicians; Dashboard v1 with defined metrics and charts; global search.
- Tests: 54 unit/integration, 12 end-to-end — all passing.

## 2026-11-30 — Phase 1: Foundation
- Next.js 16 + TypeScript app, Tailwind design system (light/dark), app shell with grouped collapsible navigation, global search (Ctrl K), quick-create menu, notifications.
- PostgreSQL schema and migrations; row-level security on every tenant table; audit triggers; transactional event outbox with an idempotent processor and cron endpoint.
- Authentication: first-run setup, sign in, password reset, invite-only sign-up, sessions list/revoke, password change.
- Permissions: 60+ permission codes, built-in Owner/Admin/Office/Technician/Sales roles, custom roles editor.
- Team: invite (with honest email status), accept, change role, deactivate (signs out), reactivate, profile fields.
- Settings: company details, business hours, PEI statutory holidays + custom closed days, scheduling/billing rules, tax rates (HST 15%), integrations status, email log, audit log.
- Modules not yet built show an honest "Planned" page.
- Tests: 21 unit/integration (tenant isolation, permissions, invitations, events, holidays) + 8 end-to-end browser tests — all passing.

## 2026-11-30
- Planning docs created: product spec, architecture, schema, roadmap, integrations, API, testing, known issues, feature checklist.
- Owner decisions recorded (PRODUCT_SPEC.md §3).
- Owner decision: crew are employees; province selected at onboarding; PEI payroll rules first. Payroll scope expanded (PRODUCT_SPEC §4a).
- No application code yet.
