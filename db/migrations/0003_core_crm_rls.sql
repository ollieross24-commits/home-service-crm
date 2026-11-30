-- Phase 2: tenant isolation, constraints and search indexes for the core CRM tables.
CREATE EXTENSION IF NOT EXISTS btree_gist;
--> statement-breakpoint
CREATE EXTENSION IF NOT EXISTS pg_trgm;
--> statement-breakpoint
SELECT app_enable_tenant_rls(t) FROM unnest(ARRAY[
  'service_categories','services','custom_field_definitions','lead_sources','customers','addresses','notes','tasks',
  'lead_stages','leads','files','signatures','estimates','estimate_items','crews','crew_members','jobs','job_items',
  'job_assignments','job_status_history','checklist_templates','job_checklist_items','job_indicators'
]::regclass[]) t;
--> statement-breakpoint
SELECT app_add_updated_at_trigger(t) FROM unnest(ARRAY[
  'service_categories','services','custom_field_definitions','lead_sources','customers','addresses','notes','tasks',
  'lead_stages','leads','estimates','crews','jobs','checklist_templates','job_indicators'
]::regclass[]) t;
--> statement-breakpoint
SELECT app_add_audit_trigger(t) FROM unnest(ARRAY['services','customers','estimates','jobs','signatures']::regclass[]) t;
--> statement-breakpoint
-- Signatures are evidence: never updated or deleted by the app.
REVOKE UPDATE, DELETE ON signatures FROM crm_app;
--> statement-breakpoint
REVOKE UPDATE, DELETE ON job_status_history FROM crm_app;
--> statement-breakpoint
-- No employee can be booked on two overlapping jobs.
ALTER TABLE job_assignments ADD CONSTRAINT job_assignments_no_overlap
  EXCLUDE USING gist (user_id WITH =, during WITH &&) WHERE (active AND during IS NOT NULL);
--> statement-breakpoint
ALTER TABLE jobs ADD CONSTRAINT jobs_time_order CHECK (ends_at IS NULL OR starts_at IS NULL OR ends_at > starts_at);
--> statement-breakpoint
ALTER TABLE jobs ADD CONSTRAINT jobs_scheduled_has_time CHECK (status IN ('unscheduled','cancelled') OR starts_at IS NOT NULL);
--> statement-breakpoint
ALTER TABLE estimate_items ADD CONSTRAINT estimate_items_qty_positive CHECK (quantity > 0);
--> statement-breakpoint
ALTER TABLE job_items ADD CONSTRAINT job_items_qty_positive CHECK (quantity > 0);
--> statement-breakpoint
ALTER TABLE estimates ADD CONSTRAINT estimates_totals_nonneg CHECK (subtotal_cents >= 0 AND discount_cents >= 0 AND tax_cents >= 0 AND total_cents >= 0);
--> statement-breakpoint
ALTER TABLE jobs ADD CONSTRAINT jobs_totals_nonneg CHECK (subtotal_cents >= 0 AND discount_cents >= 0 AND tax_cents >= 0 AND total_cents >= 0);
--> statement-breakpoint
-- Fuzzy search
CREATE INDEX customers_search_trgm ON customers USING gin ((coalesce(display_name,'') || ' ' || coalesce(email,'') || ' ' || coalesce(phone,'')) gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX leads_search_trgm ON leads USING gin ((coalesce(display_name,'') || ' ' || coalesce(email,'') || ' ' || coalesce(phone,'')) gin_trgm_ops);
--> statement-breakpoint
CREATE INDEX addresses_search_trgm ON addresses USING gin ((coalesce(line1,'') || ' ' || coalesce(city,'')) gin_trgm_ops);
