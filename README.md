# Ross' Washes CRM

All-in-one operating system for an exterior cleaning business: leads, customers, estimates, jobs, scheduling, service plans, canvassing, inbox, team, payroll, invoicing, payments, bookkeeping, reports and automations.

Planning and status live in [`docs/`](docs/) — start with `PRODUCT_SPEC.md`, `IMPLEMENTATION_ROADMAP.md` and `FEATURE_CHECKLIST.md`.

## Run locally

Requirements: Node 22, PostgreSQL 15+.

```bash
npm install
cp .env.example .env.local   # then fill in secrets
```

Create the two database roles (once):

```sql
create role crm_owner login password 'crm_owner' createdb;
create role crm_app login password 'crm_app' nobypassrls;
create database crm_dev owner crm_owner;
```

```bash
npm run db:migrate
npm run dev
```

Open http://localhost:3000/setup to create the owner account and business.

## Tests

```bash
npm test        # unit + integration against crm_test
npm run e2e     # browser tests against crm_e2e
```
