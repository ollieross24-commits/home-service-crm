CREATE TABLE "outbound_workflow_runs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"workflow_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"steps" jsonb NOT NULL,
	"step_id" text,
	"waiting" boolean DEFAULT false NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"due_at" timestamp with time zone DEFAULT now() NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"detail" text,
	"log" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"event_id" uuid,
	"started_by" uuid,
	"ended_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_workflows" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"trigger" jsonb NOT NULL,
	"steps" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"enabled_at" timestamp with time zone,
	"again" boolean DEFAULT false NOT NULL,
	"stop_on_reply" boolean DEFAULT true NOT NULL,
	"stop_on_booked" boolean DEFAULT true NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_messages" ADD COLUMN "run_id" uuid;--> statement-breakpoint
ALTER TABLE "outbound_workflow_runs" ADD CONSTRAINT "outbound_workflow_runs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_workflow_runs" ADD CONSTRAINT "outbound_workflow_runs_workflow_id_outbound_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."outbound_workflows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_workflow_runs" ADD CONSTRAINT "outbound_workflow_runs_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_workflow_runs" ADD CONSTRAINT "outbound_workflow_runs_started_by_user_id_fk" FOREIGN KEY ("started_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_workflows" ADD CONSTRAINT "outbound_workflows_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_workflows" ADD CONSTRAINT "outbound_workflows_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_workflow_runs_due_idx" ON "outbound_workflow_runs" USING btree ("status","due_at");--> statement-breakpoint
CREATE INDEX "outbound_workflow_runs_prospect_idx" ON "outbound_workflow_runs" USING btree ("prospect_id","created_at");--> statement-breakpoint
CREATE INDEX "outbound_workflow_runs_workflow_idx" ON "outbound_workflow_runs" USING btree ("workflow_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_workflow_runs_event_uq" ON "outbound_workflow_runs" USING btree ("workflow_id","event_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_workflow_runs_one_uq" ON "outbound_workflow_runs" USING btree ("workflow_id","prospect_id") WHERE status = 'active';--> statement-breakpoint
CREATE INDEX "outbound_workflows_org_idx" ON "outbound_workflows" USING btree ("organization_id","created_at");--> statement-breakpoint
ALTER TABLE "outbound_messages" ADD CONSTRAINT "outbound_messages_run_id_outbound_workflow_runs_id_fk" FOREIGN KEY ("run_id") REFERENCES "public"."outbound_workflow_runs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_messages_run_idx" ON "outbound_messages" USING btree ("run_id");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_workflows');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_workflow_runs');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_workflows');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_workflow_runs');
