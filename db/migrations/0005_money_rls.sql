-- Phase 3: money tables — tenant isolation, immutability of financial records, balanced journals.
SELECT app_enable_tenant_rls(t) FROM unnest(ARRAY[
  'invoices','invoice_items','payments','refunds','disputes','customer_payment_profiles',
  'ledger_accounts','journal_entries','journal_lines','expense_categories','expenses','bank_transactions'
]::regclass[]) t;
--> statement-breakpoint
SELECT app_add_updated_at_trigger(t) FROM unnest(ARRAY['invoices','payments','refunds','disputes','customer_payment_profiles','ledger_accounts','expense_categories','expenses','bank_transactions']::regclass[]) t;
--> statement-breakpoint
SELECT app_add_audit_trigger(t) FROM unnest(ARRAY['invoices','payments','refunds','disputes','expenses','ledger_accounts','customer_payment_profiles']::regclass[]) t;
--> statement-breakpoint
-- Webhook log is system-only.
REVOKE ALL ON webhook_events FROM crm_app;
--> statement-breakpoint
-- Financial history is append-only for the app role: no deleting payments, refunds or journal lines.
REVOKE DELETE ON payments, refunds, disputes, journal_entries, journal_lines FROM crm_app;
--> statement-breakpoint
REVOKE UPDATE ON journal_entries, journal_lines FROM crm_app;
--> statement-breakpoint
ALTER TABLE journal_lines ADD CONSTRAINT journal_lines_one_side CHECK ((debit_cents >= 0 AND credit_cents >= 0) AND (debit_cents = 0 OR credit_cents = 0) AND (debit_cents + credit_cents) > 0);
--> statement-breakpoint
ALTER TABLE payments ADD CONSTRAINT payments_amounts_nonneg CHECK (amount_cents >= 0 AND tip_cents >= 0 AND fee_cents >= 0);
--> statement-breakpoint
ALTER TABLE refunds ADD CONSTRAINT refunds_amount_pos CHECK (amount_cents > 0);
--> statement-breakpoint
ALTER TABLE invoices ADD CONSTRAINT invoices_totals_nonneg CHECK (subtotal_cents >= 0 AND discount_cents >= 0 AND tax_cents >= 0 AND total_cents >= 0 AND amount_paid_cents >= 0 AND amount_refunded_cents >= 0);
--> statement-breakpoint
ALTER TABLE expenses ADD CONSTRAINT expenses_amounts CHECK (amount_cents >= 0 AND tax_cents >= 0 AND total_cents = amount_cents + tax_cents);
--> statement-breakpoint
-- Every journal entry must balance. Checked at commit so lines can be inserted one by one.
CREATE OR REPLACE FUNCTION app_check_entry_balanced() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_entry uuid := COALESCE(NEW.entry_id, OLD.entry_id);
  v_diff bigint;
  v_n int;
BEGIN
  SELECT COALESCE(SUM(debit_cents) - SUM(credit_cents), 0), COUNT(*) INTO v_diff, v_n FROM journal_lines WHERE entry_id = v_entry;
  IF v_n > 0 AND v_diff <> 0 THEN
    RAISE EXCEPTION 'Journal entry % does not balance (difference % cents)', v_entry, v_diff USING ERRCODE = '23514';
  END IF;
  RETURN NULL;
END $$;
--> statement-breakpoint
CREATE CONSTRAINT TRIGGER journal_lines_balanced AFTER INSERT OR UPDATE OR DELETE ON journal_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION app_check_entry_balanced();
