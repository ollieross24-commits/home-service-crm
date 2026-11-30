-- Foundation: tenant isolation (row-level security), updated_at triggers, audit triggers.
--
-- Request-scoped connections run as role `crm_app` and set two transaction-local settings:
--   app.org_id  -> the active organization
--   app.user_id -> the acting user
-- Every tenant table only exposes rows whose organization_id equals app.org_id.
-- Background jobs/webhooks connect as the table owner, which bypasses RLS, and must set the org explicitly.

DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'crm_app') THEN
    CREATE ROLE crm_app NOLOGIN;
  END IF;
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_current_org() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.org_id', true), '')::uuid
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_current_user() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.user_id', true), '')::uuid
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_touch_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;
--> statement-breakpoint
-- Enable tenant RLS on a table that has an organization_id column, and grant the app role access.
CREATE OR REPLACE FUNCTION app_enable_tenant_rls(tbl regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('ALTER TABLE %s ENABLE ROW LEVEL SECURITY', tbl);
  EXECUTE format('DROP POLICY IF EXISTS tenant_isolation ON %s', tbl);
  EXECUTE format(
    'CREATE POLICY tenant_isolation ON %s FOR ALL TO crm_app USING (organization_id = app_current_org()) WITH CHECK (organization_id = app_current_org())',
    tbl);
  EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %s TO crm_app', tbl);
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_add_updated_at_trigger(tbl regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('DROP TRIGGER IF EXISTS touch_updated_at ON %s', tbl);
  EXECUTE format('CREATE TRIGGER touch_updated_at BEFORE UPDATE ON %s FOR EACH ROW EXECUTE FUNCTION app_touch_updated_at()', tbl);
END $$;
--> statement-breakpoint
-- Generic audit trigger: records who changed what on sensitive tables.
CREATE OR REPLACE FUNCTION app_audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_org uuid;
  v_id uuid;
  v_before jsonb;
  v_after jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_before := to_jsonb(OLD);
    v_org := (v_before->>'organization_id')::uuid;
    v_id := (v_before->>'id')::uuid;
  ELSIF TG_OP = 'UPDATE' THEN
    v_before := to_jsonb(OLD);
    v_after := to_jsonb(NEW);
    IF v_before - 'updated_at' = v_after - 'updated_at' THEN
      RETURN NEW;
    END IF;
    v_org := (v_after->>'organization_id')::uuid;
    v_id := (v_after->>'id')::uuid;
  ELSE
    v_after := to_jsonb(NEW);
    v_org := (v_after->>'organization_id')::uuid;
    v_id := (v_after->>'id')::uuid;
  END IF;

  -- organizations table: the row id is the org id
  IF TG_TABLE_NAME = 'organizations' THEN
    v_org := v_id;
  END IF;

  -- strip secrets from audit payloads
  v_before := v_before - 'credentials_encrypted' - 'token_hash' - 'sin_encrypted';
  v_after := v_after - 'credentials_encrypted' - 'token_hash' - 'sin_encrypted';

  INSERT INTO audit_logs (organization_id, actor_user_id, actor_type, action, entity_type, entity_id, before, after)
  VALUES (
    v_org,
    app_current_user(),
    CASE WHEN app_current_user() IS NULL THEN 'system' ELSE 'user' END,
    lower(TG_OP),
    TG_TABLE_NAME,
    v_id,
    v_before,
    v_after
  );
  RETURN COALESCE(NEW, OLD);
END $$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_add_audit_trigger(tbl regclass) RETURNS void
LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('DROP TRIGGER IF EXISTS audit_row ON %s', tbl);
  EXECUTE format('CREATE TRIGGER audit_row AFTER INSERT OR UPDATE OR DELETE ON %s FOR EACH ROW EXECUTE FUNCTION app_audit_row()', tbl);
END $$;
--> statement-breakpoint
-- Organizations: a member can see/update only the active org. Inserts happen via owner connection.
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY org_self ON organizations FOR ALL TO crm_app USING (id = app_current_org()) WITH CHECK (id = app_current_org());
--> statement-breakpoint
GRANT SELECT, UPDATE ON organizations TO crm_app;
--> statement-breakpoint
SELECT app_enable_tenant_rls('roles');
--> statement-breakpoint
SELECT app_enable_tenant_rls('memberships');
--> statement-breakpoint
SELECT app_enable_tenant_rls('invitations');
--> statement-breakpoint
SELECT app_enable_tenant_rls('audit_logs');
--> statement-breakpoint
-- audit logs are append-only for the app role
REVOKE UPDATE, DELETE ON audit_logs FROM crm_app;
--> statement-breakpoint
SELECT app_enable_tenant_rls('domain_events');
--> statement-breakpoint
REVOKE UPDATE, DELETE ON domain_events FROM crm_app;
--> statement-breakpoint
SELECT app_enable_tenant_rls('tax_rates');
--> statement-breakpoint
SELECT app_enable_tenant_rls('holidays');
--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_emails');
--> statement-breakpoint
SELECT app_enable_tenant_rls('notifications');
--> statement-breakpoint
SELECT app_enable_tenant_rls('integrations');
--> statement-breakpoint
SELECT app_enable_tenant_rls('number_sequences');
--> statement-breakpoint
-- Users: the app role may read profiles of users who share the active org, and update its own name.
ALTER TABLE "user" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY user_same_org ON "user" FOR SELECT TO crm_app USING (
  id = app_current_user()
  OR EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = "user".id AND m.organization_id = app_current_org())
);
--> statement-breakpoint
CREATE POLICY user_self_update ON "user" FOR UPDATE TO crm_app USING (id = app_current_user()) WITH CHECK (id = app_current_user());
--> statement-breakpoint
GRANT SELECT, UPDATE (name, image, updated_at) ON "user" TO crm_app;
--> statement-breakpoint
-- event_consumptions has no org column; only background jobs (owner) touch it.
REVOKE ALL ON event_consumptions FROM crm_app;
--> statement-breakpoint
SELECT app_add_updated_at_trigger(t) FROM unnest(ARRAY['organizations','roles','memberships','invitations','tax_rates','holidays','integrations','"user"','session','account','verification']::regclass[]) t;
--> statement-breakpoint
SELECT app_add_audit_trigger(t) FROM unnest(ARRAY['organizations','roles','memberships','invitations','tax_rates','integrations']::regclass[]) t;
