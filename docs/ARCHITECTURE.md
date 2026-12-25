# Architecture

Status: **Draft — awaiting owner approval** · Last updated: 2026-11-30

## 1. Stack

| Layer | Choice | Reason |
|---|---|---|
| Framework | Next.js (App Router), TypeScript strict | One codebase for the office app, `/field` PWA, customer pages, REST API, webhooks. |
| Database | PostgreSQL (Supabase) | Relational, row-level security (RLS), storage, realtime. |
| Data access | Drizzle ORM + hand-reviewed SQL migrations | Typed queries; RLS policies, triggers and constraints written in SQL. |
| Validation | Zod | Same schema for forms, API, AI tools. |
| Auth | Better Auth (email/password, reset, sessions, rate limits) running inside the app, data in Postgres | Works identically locally and in production; invite-only sign-up enforced server-side. |
| Background jobs | Transactional outbox (`domain_events`) + in-app processor (`event_consumptions` per consumer), triggered right after each command and by Vercel Cron every minute | No external service; retries with backoff; exactly-once success per consumer. Inngest can replace the runner later without changing producers. |
| UI | Tailwind CSS + shadcn/ui (Radix) + lucide icons, custom theme, light/dark | Accessible primitives, original look. |
| Calendar DnD | dnd-kit, custom scheduler | Crew/resource views without paid libraries. |
| Charts | Recharts | |
| Maps | Google Maps JS API (+ Geocoding, Directions, Street View, Drawing) | |
| Payments | Stripe (business's own account) | Simplest; see INTEGRATIONS.md. |
| SMS / calls | Quo API | Owner already uses it. |
| Email | Resend | Simple API, domain verification, webhooks. |
| PDFs | @react-pdf/renderer | Estimates, invoices, agreements, job sheets, pay stubs. |
| AI | Drafts only, through a free Cloudflare Workers AI account each business connects itself. A person sends every draft. | Owner decision, 2026-12-23: AI is fine only if it's free. |
| Errors | Sentry | |
| Tests | Vitest, pgTAP, Playwright | |

## 2. Code layout

```
src/
  app/                 # routes: (app) office UI, field/, p/ (public customer pages), api/
  server/
    domain/<module>/   # business logic: commands + queries, the ONLY place that writes
    auth/              # session, permission checks (can(user, 'invoices.refund'))
    events/            # domain event emitter → outbox table → Inngest
    integrations/      # providers: payments/, messaging/, email/, maps/
    db/                # drizzle schema, client
  components/          # design system + module components
  lib/                 # money, dates/timezone, tax, formatting
supabase/migrations/   # SQL migrations (RLS, triggers, constraints)
tests/                 # unit, integration, db (pgTAP), e2e (Playwright)
```

### Rule: one path for every write

UI server actions, the REST API and automations all call the same `server/domain` command functions. Each command:

1. Resolves the actor (user or API key) and organization.
2. Checks permission server-side.
3. Validates input with Zod.
4. Runs in a transaction.
5. Writes an outbox event (`job.completed` etc.) in the same transaction.
6. Writes audit entries for sensitive tables (also enforced by DB triggers).

## 3. Multi-tenancy & security

- Every business-owned row has `organization_id`. RLS policies require membership in that org: `organization_id = any(auth_org_ids())`.
- Server code uses the user-scoped DB client (RLS applies). The service-role client is used only by webhooks/background jobs, which set the org explicitly and are covered by tests.
- Permissions: `roles` hold a set of permission codes (`customers.view`, `customers.export`, `invoices.refund`, …). Owner/Admin/Office/Technician/Sales are seeded templates; custom roles are allowed. Field-level limits (e.g. technicians can't see prices) are permission codes too.
- Public customer pages use unguessable signed tokens scoped to one document, expiring, revocable.
- Webhooks: signature verification + `webhook_events` unique (provider, event_id) for idempotency.
- Rate limiting on auth, public forms and API (Upstash Redis or Postgres-based limiter).
- File uploads: private buckets, signed URLs, MIME/size checks, images re-encoded.
- Secrets only in Vercel/Supabase env; integration credentials stored encrypted (pgsodium/Vault).

## 4. Events, automations, notifications

`domain_events` (outbox) → Inngest function fan-out → automations engine, notifications, review requests, recurring generation. Each consumer records `(consumer, event_id)` to prevent duplicates. Failed runs retry with backoff and land in automation run history with errors.

## 5. Scheduling

Jobs have `starts_at`/`ends_at` (tstzrange). `job_assignments` carry the range; an exclusion constraint (btree_gist) prevents overlapping assignments for the same employee. Booking validation also checks company hours, closed days/holidays, minimum length/price, travel buffer and employee availability. 30-minute snapping in the UI.

## 6. Recurring service plans

Plans store an RRULE-style frequency. A daily Inngest cron materializes visits N days ahead into `service_plan_visits` (unique on `plan_id, visit_number`) and creates jobs linked 1:1 (`jobs.service_plan_visit_id` unique). Re-running is safe.

## 7. Bookkeeping

Double-entry general ledger. Domain commands post journal entries automatically (invoice issued → AR/Revenue/HST payable; payment → Bank (Stripe clearing)/AR; expense → Expense/ITC/Bank; payroll → Wages/Bank). Entries are immutable; corrections are reversing entries. Reports read from the ledger. See DATABASE_SCHEMA.md §Accounting.

## 8. Field PWA

Installable, service worker caches the app shell and today's jobs. Status updates, notes, checklist ticks and photos queue in IndexedDB when offline and sync with idempotency keys. Location: `watchPosition` only while the canvassing screen is open and the rep has opted in; pings stored with rep + timestamp; owner-visible only.

## 9. AI assistant (removed from scope)

Not being built. The original design was: Claude with tool definitions mapped to domain queries/commands. The assistant acts **as the logged-in user** (same permission checks). Read tools run directly; write tools return a proposed action the user must confirm; bulk messages and refunds always require explicit confirmation. Every tool call is logged in `ai_actions`. The MCP server exposes the same tools with API-key auth.

## 9a. Decisions made during Phase 1 (2026-11-30)

- **Docker is unavailable in the build sandbox**, so local development runs on plain PostgreSQL 16 rather than the Supabase CLI stack. Production still targets Supabase Postgres (or any Postgres 15+).
- **Tenant isolation** is enforced with Postgres row-level security keyed on transaction-local settings (`app.org_id`, `app.user_id`). Requests use the `crm_app` role (subject to RLS); migrations, auth, webhooks and background jobs use the owner role and must filter by organization explicitly.
- **Audit logs** are written by database triggers, so every change to sensitive tables is captured with the acting user even if application code forgets. An update keeps only the columns that changed plus what names the row; keys, tokens, pictures and note texts are replaced by a marker. `src/lib/change-history.ts` holds the words for every followed table, who may read about it, and which columns may show their value; a test fails when a followed table is missing there. Changes through `systemDb()` have no person on them, so use `withSystemTenant(actor, …)` for what somebody does. List downloads are recorded with `noteExport`.
- **Next.js 16** with Cache Components disabled: nearly every view is per-user live data.
- **Forms** submit through server actions; validation errors keep the user's input.

## 10. Environments

- Local: PostgreSQL 16 + `npm run dev`. Integrations in test mode / not connected.
- Preview/Prod: Vercel + Supabase project (Canada region `ca-central-1` if available on plan).
- Backups: Supabase daily backups + PITR when on paid plan; monthly restore drill documented.
