SELECT app_enable_tenant_rls('web_forms');
--> statement-breakpoint
SELECT app_enable_tenant_rls('form_submissions');
--> statement-breakpoint
SELECT app_add_updated_at_trigger('web_forms');
--> statement-breakpoint
SELECT app_add_audit_trigger('web_forms');
