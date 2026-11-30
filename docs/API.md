# API

Status: **Planned (Phase 8)** · Last updated: 2026-11-30

- Base: `/api/v1`, JSON, organization-scoped.
- Auth: `Authorization: Bearer <api key>`; keys are hashed at rest, have scopes (same permission codes as roles), and can be revoked.
- Every endpoint calls the same domain commands/queries as the UI — no separate business logic.
- Pagination: cursor (`?cursor=&limit=`). Errors: `{ error: { code, message, details } }`.
- Idempotency: `Idempotency-Key` header on POST.
- Rate limited per key.

## Planned resources
customers, addresses, leads, estimates, jobs, service-plans, invoices, payments (read), expenses, employees (read), tasks, messages (send), reports.

## Action endpoints
`POST /jobs/{id}/schedule`, `/jobs/{id}/status`, `/estimates/{id}/send`, `/invoices/{id}/send`, `/leads/{id}/convert`, `/messages/send`.

## Outbound webhooks
Subscribers receive signed (`HMAC-SHA256`) domain events: `lead.created`, `job.completed`, `payment.received`, etc.

## Inbound webhooks
`/api/webhooks/stripe`, `/api/webhooks/quo`, `/api/webhooks/resend` — signature-verified, idempotent.

## MCP server
Exposes the AI assistant's tool set over MCP with API-key auth, so Claude or other authorized agents can use the CRM with the same permissions and confirmation rules.
