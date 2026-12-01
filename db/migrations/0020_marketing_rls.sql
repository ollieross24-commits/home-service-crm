SELECT app_enable_tenant_rls('campaigns');
--> statement-breakpoint
SELECT app_enable_tenant_rls('campaign_recipients');
--> statement-breakpoint
SELECT app_add_updated_at_trigger('campaigns');
--> statement-breakpoint
SELECT app_add_audit_trigger('campaigns');
