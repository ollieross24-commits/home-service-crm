SELECT app_enable_tenant_rls(t) FROM unnest(ARRAY['agreement_templates','service_plans','service_plan_items','service_plan_visits','agreements']::regclass[]) t;
--> statement-breakpoint
SELECT app_add_updated_at_trigger(t) FROM unnest(ARRAY['agreement_templates','service_plans','service_plan_visits','agreements']::regclass[]) t;
--> statement-breakpoint
SELECT app_add_audit_trigger(t) FROM unnest(ARRAY['service_plans','agreements','agreement_templates']::regclass[]) t;
--> statement-breakpoint
ALTER TABLE jobs ADD CONSTRAINT jobs_service_plan_visit_fk FOREIGN KEY (service_plan_visit_id) REFERENCES service_plan_visits(id) ON DELETE SET NULL;
--> statement-breakpoint
ALTER TABLE service_plans ADD CONSTRAINT service_plans_dates CHECK (end_date > start_date AND term_months > 0);
--> statement-breakpoint
ALTER TABLE service_plans ADD CONSTRAINT service_plans_custom_interval CHECK (frequency <> 'custom' OR (custom_every > 0 AND custom_unit IS NOT NULL));
--> statement-breakpoint
-- A signed agreement's text can't change.
CREATE OR REPLACE FUNCTION app_agreement_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'signed' AND (NEW.rendered_body <> OLD.rendered_body OR NEW.body_hash <> OLD.body_hash) THEN
    RAISE EXCEPTION 'Signed agreements cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER agreements_immutable BEFORE UPDATE ON agreements FOR EACH ROW EXECUTE FUNCTION app_agreement_immutable();
