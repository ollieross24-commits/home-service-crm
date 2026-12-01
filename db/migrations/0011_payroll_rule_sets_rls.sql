SELECT app_enable_tenant_rls('payroll_rule_sets');
--> statement-breakpoint
SELECT app_add_updated_at_trigger('payroll_rule_sets');
--> statement-breakpoint
SELECT app_add_audit_trigger('payroll_rule_sets');
