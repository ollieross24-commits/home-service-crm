ALTER TABLE "invoices" ADD COLUMN "service_plan_id" uuid;--> statement-breakpoint
ALTER TABLE "automations" ADD COLUMN "audience" jsonb;