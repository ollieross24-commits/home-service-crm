SELECT app_enable_tenant_rls('customer_vehicles');
--> statement-breakpoint
SELECT app_add_updated_at_trigger('customer_vehicles');
--> statement-breakpoint
SELECT app_add_audit_trigger('customer_vehicles');
