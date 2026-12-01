SELECT app_enable_tenant_rls(t) FROM unnest(ARRAY['employee_profiles','pay_rates','availability','time_off','shifts','time_entries','pay_runs','pay_stubs','pay_stub_lines','pay_adjustments','remittances']::regclass[]) t;
--> statement-breakpoint
SELECT app_add_updated_at_trigger(t) FROM unnest(ARRAY['employee_profiles','time_off','shifts','time_entries','pay_runs','pay_stubs','remittances']::regclass[]) t;
--> statement-breakpoint
SELECT app_add_audit_trigger(t) FROM unnest(ARRAY['employee_profiles','pay_rates','time_entries','pay_runs','pay_stubs','remittances','pay_adjustments']::regclass[]) t;
--> statement-breakpoint
-- Pay rate history is never edited or deleted by the app; new rates close the previous one.
REVOKE DELETE ON pay_rates FROM crm_app;
--> statement-breakpoint
CREATE UNIQUE INDEX time_entries_one_open ON time_entries (organization_id, user_id) WHERE clock_out_at IS NULL;
--> statement-breakpoint
ALTER TABLE time_entries ADD CONSTRAINT time_entries_order CHECK (clock_out_at IS NULL OR clock_out_at > clock_in_at);
--> statement-breakpoint
ALTER TABLE time_entries ADD CONSTRAINT time_entries_breaks CHECK (break_minutes >= 0);
--> statement-breakpoint
ALTER TABLE pay_rates ADD CONSTRAINT pay_rates_amount CHECK (amount >= 0 AND (effective_to IS NULL OR effective_to > effective_from));
--> statement-breakpoint
ALTER TABLE availability ADD CONSTRAINT availability_times CHECK (end_time > start_time AND weekday BETWEEN 0 AND 6);
--> statement-breakpoint
ALTER TABLE shifts ADD CONSTRAINT shifts_order CHECK (ends_at > starts_at);
--> statement-breakpoint
ALTER TABLE time_off ADD CONSTRAINT time_off_order CHECK (ends_on >= starts_on);
--> statement-breakpoint
-- Approved/paid pay stubs are frozen except for payment details.
CREATE OR REPLACE FUNCTION app_pay_stub_frozen() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE v_status pay_run_status;
BEGIN
  SELECT status INTO v_status FROM pay_runs WHERE id = OLD.pay_run_id;
  IF v_status IN ('approved','paid') AND (
      NEW.gross_cents <> OLD.gross_cents OR NEW.net_cents <> OLD.net_cents OR NEW.cpp_cents <> OLD.cpp_cents OR NEW.cpp2_cents <> OLD.cpp2_cents
      OR NEW.ei_cents <> OLD.ei_cents OR NEW.federal_tax_cents <> OLD.federal_tax_cents OR NEW.provincial_tax_cents <> OLD.provincial_tax_cents
      OR NEW.vacation_pay_cents <> OLD.vacation_pay_cents) THEN
    RAISE EXCEPTION 'Approved pay stubs cannot be changed; record an adjustment in the next pay run' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER pay_stubs_frozen BEFORE UPDATE ON pay_stubs FOR EACH ROW EXECUTE FUNCTION app_pay_stub_frozen();
