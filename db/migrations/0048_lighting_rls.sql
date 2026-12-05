SELECT app_enable_tenant_rls('light_measurements');
--> statement-breakpoint
SELECT app_add_updated_at_trigger('light_measurements');
--> statement-breakpoint
SELECT app_add_audit_trigger('light_measurements');
--> statement-breakpoint
-- Platform-wide counters: only the server's owner connection uses them. RLS with no policy shuts the app role out.
ALTER TABLE "platform_usage" ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
REVOKE ALL ON "platform_usage" FROM crm_app;
