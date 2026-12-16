CREATE TABLE "lead_response_jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"dedupe_key" text NOT NULL,
	"due_at" timestamp with time zone NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"detail" text,
	"executed_at" timestamp with time zone,
	"payload" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "lead_response_jobs" ADD CONSTRAINT "lead_response_jobs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "lead_response_dedupe_uq" ON "lead_response_jobs" USING btree ("organization_id","kind","dedupe_key");--> statement-breakpoint
CREATE INDEX "lead_response_due_idx" ON "lead_response_jobs" USING btree ("status","due_at");--> statement-breakpoint
CREATE INDEX "lead_response_org_idx" ON "lead_response_jobs" USING btree ("organization_id","kind","created_at");--> statement-breakpoint
SELECT app_enable_tenant_rls('lead_response_jobs');--> statement-breakpoint
SELECT app_add_updated_at_trigger('lead_response_jobs');
