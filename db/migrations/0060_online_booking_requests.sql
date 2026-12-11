CREATE TABLE "booking_blocks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"date_from" date NOT NULL,
	"date_to" date NOT NULL,
	"start_minute" integer,
	"end_minute" integer,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "online_request_status" text;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "online_requested_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "online_resolved_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "requested_start" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "requested_end" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "jobs" ADD COLUMN "arrival_window_minutes" integer;--> statement-breakpoint
ALTER TABLE "booking_blocks" ADD CONSTRAINT "booking_blocks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "booking_blocks" ADD CONSTRAINT "booking_blocks_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "booking_blocks_org_idx" ON "booking_blocks" USING btree ("organization_id","date_from","date_to");--> statement-breakpoint
CREATE INDEX "jobs_online_request_idx" ON "jobs" USING btree ("organization_id","online_request_status");--> statement-breakpoint
SELECT app_enable_tenant_rls('booking_blocks');
--> statement-breakpoint
SELECT app_add_updated_at_trigger('booking_blocks');
--> statement-breakpoint
SELECT app_add_audit_trigger('booking_blocks');
