SELECT app_enable_tenant_rls('light_installs');
--> statement-breakpoint
SELECT app_add_updated_at_trigger('light_installs');
--> statement-breakpoint
SELECT app_add_audit_trigger('light_installs');
