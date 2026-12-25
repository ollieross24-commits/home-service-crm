# Database Schema

Status: **Draft — awaiting owner approval** · Last updated: 2026-11-30

## Conventions

- `id uuid primary key default gen_random_uuid()`
- `organization_id uuid not null references organizations` on every business table, first column of most indexes
- `created_at`, `updated_at timestamptz` (trigger-maintained), `created_by uuid`
- `deleted_at timestamptz` soft delete on customer-facing records (customers, leads, jobs, estimates, …). Financial records are **never** deleted — they are voided or reversed.
- Money: `bigint` cents + `currency char(3) default 'CAD'`
- Status columns: Postgres enums or `text` + check constraints
- RLS enabled on every table; audit trigger on sensitive tables

## Tables by domain

### Tenancy, identity, permissions
| Table | Notes |
|---|---|
| organizations | name, slug, timezone, currency, logo, branding, business hours JSON, settings JSON |
| profiles | 1:1 with `auth.users`; name, phone, avatar |
| memberships | user ↔ org, role_id, status (invited/active/deactivated) |
| roles | org-scoped; `is_system`, name |
| role_permissions | role_id, permission code |
| invitations | email, role, token hash, expires_at, accepted_at |
| api_keys | hashed key, scopes, last_used_at, revoked_at |
| audit_logs | actor, action (insert, update, delete, export), table, record_id, before/after JSONB (what changed, without secrets), seq (order within one transaction), ip |

### Team
| employees | membership_id (nullable for non-login crew), pay_type, active |
| employee_pay_rates | effective_from/to, type (hourly/commission %/flat per job), amount — history, never overwritten |
| crews, crew_members | |
| availability_rules, time_off, shifts | weekly schedules, exceptions |
| time_entries | clock in/out, breaks (unpaid), job_id optional, GPS at punch |
| location_pings | employee, lat/lng, accuracy, at (foreground only) |

### Customers & sales
| customers | name, company, emails, phones, tags[], lead_source_id, card_on_file flag, custom_fields JSONB, archived_at, merged_into_id |
| addresses | customer_id, line1…postal, lat/lng, notes, is_primary |
| contact_consents | customer/lead, channel (sms/email), type (express/implied CASL), source, captured_at, expires_at, revoked_at |
| lead_sources | seeded (Door Knock, Map, Import, Referral, Google, Website, Facebook, Yelp, Angi) + custom |
| leads | contact fields, address, stage, source, owner, value, converted_customer_id, campaign_id |
| lead_stages | configurable pipeline |
| tasks | polymorphic link (entity_type, entity_id), assignee, due, done |
| notes | polymorphic, internal |
| custom_field_definitions | entity (customer/job/lead), type, options |
| tags | |

### Price book, estimates, forms
| service_categories, services | name, color, default price, unit, duration, tax_rate_id, active |
| tax_rates | name (HST), rate (basis points), compound, active |
| estimates | customer/lead, address, status (draft/sent/viewed/accepted/declined/expired), totals, created_by, public token, min_booking_notice |
| estimate_items | service_id, description, qty, unit_price, optional, selected, discount, tax_rate snapshot |
| signatures | polymorphic (estimate/agreement), name, image path, IP, UA, signed_at, document hash |
| quote_forms, quote_form_fields, quote_submissions | multi-step config JSON, conditional logic, submission → lead |

### Jobs & scheduling
| jobs | customer, address, estimate_id, service_plan_visit_id (unique), status (scheduled/en_route/started/completed/cancelled/rescheduled), starts_at, ends_at, salesperson_id, totals, payment_status, confirmation token |
| job_items | like estimate_items |
| job_assignments | job_id, employee_id, `during tstzrange` — EXCLUDE USING gist (employee_id =, during &&) where not cancelled |
| job_status_history | from/to, by, at, location |
| job_photos | storage path, before/after, taken_by |
| checklists, checklist_items, job_checklist_items | templates + per-job |
| job_indicators | configurable flags |
| holidays | closed dates |

### Service plans & agreements
| service_plans | customer, address, status (pending_signature/active/cancelled/expired), frequency (rrule), start/end, auto_renew, per-visit price, discount, contract value, next_visit_on |
| service_plan_items | services + plan pricing |
| service_plan_visits | plan_id, visit_number, due_on, job_id — UNIQUE(plan_id, visit_number) |
| agreement_templates | versioned body with merge fields |
| agreements | template version snapshot (rendered HTML + hash), plan_id, status, signed_at |

### Money
| invoices | number (per-org sequence), customer, job_id/plan_id, status (draft/open/paid/partially_paid/void/uncollectible), issued_on, due_on, totals snapshot, public token |
| invoice_items | snapshot of description, qty, price, tax |
| payments | invoice_id, provider, provider ref, method, amount, tip, status (pending/succeeded/failed), paid_at |
| refunds | payment_id, amount, reason, provider ref, status |
| disputes | payment_id, status, amount, evidence_due |
| payment_methods | customer, provider customer/pm id, brand, last4, consent text + timestamp (no card data) |
| webhook_events | provider, event_id UNIQUE, payload, processed_at, error |
| expenses | vendor, category, amount, tax (ITC), incurred_on, paid_on, receipt path, OCR data, job_id optional |
| expense_categories | seeded + custom, mapped to ledger account |

### Bookkeeping
| ledger_accounts | code, name, type (asset/liability/equity/income/expense), system flag |
| journal_entries | date, memo, source (entity_type, entity_id) UNIQUE per source event, reversal_of |
| journal_lines | entry_id, account_id, debit, credit — trigger enforces sum(debit)=sum(credit) |
| bank_accounts, bank_transactions | CSV import, matched_entry_id, reconciled_at |
| tax_periods | HST filing periods, totals, locked_at |

### Payroll
| pay_periods | type (daily/weekly/biweekly/monthly/custom), start/end, status (open/review/approved/paid) |
| earnings | employee, period, source (time_entry/job/commission/adjustment), rate snapshot, quantity, amount, earned_on |
| employee_tax_profiles | employee, province_of_employment, SIN (encrypted), TD1 federal claim, TD1 provincial claim, CPP/EI exempt flags, effective_from — history kept |
| payroll_jurisdictions | code (CA, PE, …), name, enabled |
| payroll_rule_sets | jurisdiction, effective_from/to, source (e.g. CRA T4127 edition), parameters JSONB (brackets, rates, basic personal amount, CPP/EI maximums, vacation %, stat holidays) |
| pay_runs | pay period, status (draft/review/approved/paid), approved_by, rule_set snapshot ids |
| pay_stubs | pay_run, employee, gross, vacation, stat pay, CPP, CPP2, EI, federal tax, provincial tax, other deductions, net, employer CPP/EI, YTD snapshot — immutable after approval |
| pay_stub_lines | earnings/deduction lines with rate + calculation inputs |
| remittances | period, amount due (employee + employer deductions + tax), due_on, remitted_on, reference |
| t4_slips | employee, year, box values, generated_at |
| payroll_payments | pay_stub, amount, method (e-transfer/cash/cheque), reference, paid_at, recorded_by |

### Communications
| conversations | channel (sms/email/team), customer_id, job_id, external thread id, unread state |
| messages | direction, body, media, status (queued/sent/delivered/failed/received), provider id, sent_by |
| calls | provider id, direction, duration, recording/transcript url |
| quick_replies, team_groups, notifications, notification_preferences | |

### Growth
| canvass_pin_statuses | seeded (Customer, Sale, Referral, Quote, Yard Sign, Lead, Not Home, Not Interested, Not Qualified, Do Not Contact, Revisit, No Answer, Pending) + custom, color |
| canvass_pins | lat/lng, address, status, rep, lead_id, notes, visited_at |
| canvass_interactions | pin history |
| territories | polygon (GeoJSON / PostGIS), assigned reps |
| objection_scripts | |
| campaigns, campaign_recipients | segment snapshot, consent check result, status, attributed revenue |
| segments | saved filter JSON |
| qr_codes | code, target, campaign_id, scans |
| referrals | referrer customer, referred lead/customer, reward |
| review_requests | customer, job, sent_at, clicked_at |

### Automation, AI, platform
| domain_events | outbox: type, payload, entity, occurred_at |
| automations | trigger, conditions JSON, actions JSON, enabled |
| automation_runs | automation_id, event_id — UNIQUE, status, attempts, error |
| integrations | provider, status, encrypted credentials ref, last_sync, error |
| ai_conversations, ai_actions | tool, input, result, approved_by |
| onboarding_progress | step, completed_at |

## Key constraints worth testing
- No overlapping assignments per employee (exclusion constraint).
- No duplicate plan visits or duplicate jobs per visit.
- No duplicate webhook processing.
- Journal entries always balance; one entry per source event.
- Pay-rate history: earnings snapshot rate at time of work.
- Approved pay stubs are immutable; corrections are new adjustment stubs.
- Payroll results match CRA PDOC for test cases.
- RLS: every table denies cross-org access.
