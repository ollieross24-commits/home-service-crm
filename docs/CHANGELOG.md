# Changelog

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
