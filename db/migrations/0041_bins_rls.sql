SELECT app_enable_tenant_rls('bin_pickup_zones');
--> statement-breakpoint
SELECT app_add_updated_at_trigger('bin_pickup_zones');
--> statement-breakpoint
SELECT app_add_audit_trigger('bin_pickup_zones');
