SELECT app_enable_tenant_rls('automations');
--> statement-breakpoint
SELECT app_enable_tenant_rls('automation_runs');
--> statement-breakpoint
SELECT app_add_updated_at_trigger('automations');
--> statement-breakpoint
SELECT app_add_audit_trigger('automations');
