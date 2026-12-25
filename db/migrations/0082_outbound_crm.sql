CREATE TABLE "outbound_activity" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"title" text NOT NULL,
	"detail" text,
	"link" text,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_deals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"pipeline_id" uuid NOT NULL,
	"stage_id" uuid NOT NULL,
	"name" text NOT NULL,
	"status" text DEFAULT 'open' NOT NULL,
	"setup_fee_cents" integer DEFAULT 0 NOT NULL,
	"monthly_cents" integer DEFAULT 0 NOT NULL,
	"expected_close" date,
	"lost_reason" text,
	"owner_id" uuid,
	"stage_changed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"closed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_fields" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"key" text NOT NULL,
	"label" text NOT NULL,
	"type" text DEFAULT 'text' NOT NULL,
	"options" text[] DEFAULT '{}' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"body" text NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_pipelines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_stages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"pipeline_id" uuid NOT NULL,
	"name" text NOT NULL,
	"color" text DEFAULT '#64748b' NOT NULL,
	"probability" integer DEFAULT 20 NOT NULL,
	"role" text DEFAULT 'contacted' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_views" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"rules" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD COLUMN "custom" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD COLUMN "score" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD COLUMN "dnd_email" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD COLUMN "dnd_sms" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD COLUMN "consent_basis" text;--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD COLUMN "consent_note" text;--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD COLUMN "consent_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outbound_activity" ADD CONSTRAINT "outbound_activity_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_activity" ADD CONSTRAINT "outbound_activity_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_activity" ADD CONSTRAINT "outbound_activity_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_deals" ADD CONSTRAINT "outbound_deals_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_deals" ADD CONSTRAINT "outbound_deals_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_deals" ADD CONSTRAINT "outbound_deals_pipeline_id_outbound_pipelines_id_fk" FOREIGN KEY ("pipeline_id") REFERENCES "public"."outbound_pipelines"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_deals" ADD CONSTRAINT "outbound_deals_stage_id_outbound_stages_id_fk" FOREIGN KEY ("stage_id") REFERENCES "public"."outbound_stages"("id") ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_deals" ADD CONSTRAINT "outbound_deals_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_fields" ADD CONSTRAINT "outbound_fields_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_notes" ADD CONSTRAINT "outbound_notes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_notes" ADD CONSTRAINT "outbound_notes_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_notes" ADD CONSTRAINT "outbound_notes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_pipelines" ADD CONSTRAINT "outbound_pipelines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_stages" ADD CONSTRAINT "outbound_stages_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_stages" ADD CONSTRAINT "outbound_stages_pipeline_id_outbound_pipelines_id_fk" FOREIGN KEY ("pipeline_id") REFERENCES "public"."outbound_pipelines"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_views" ADD CONSTRAINT "outbound_views_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_views" ADD CONSTRAINT "outbound_views_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_activity_prospect_idx" ON "outbound_activity" USING btree ("prospect_id","created_at");--> statement-breakpoint
CREATE INDEX "outbound_activity_org_idx" ON "outbound_activity" USING btree ("organization_id","kind","created_at");--> statement-breakpoint
CREATE INDEX "outbound_deals_board_idx" ON "outbound_deals" USING btree ("organization_id","pipeline_id","status");--> statement-breakpoint
CREATE INDEX "outbound_deals_prospect_idx" ON "outbound_deals" USING btree ("prospect_id");--> statement-breakpoint
CREATE INDEX "outbound_deals_stage_idx" ON "outbound_deals" USING btree ("stage_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_fields_key_uq" ON "outbound_fields" USING btree ("organization_id","key");--> statement-breakpoint
CREATE INDEX "outbound_notes_prospect_idx" ON "outbound_notes" USING btree ("prospect_id","created_at");--> statement-breakpoint
CREATE INDEX "outbound_pipelines_org_idx" ON "outbound_pipelines" USING btree ("organization_id","sort_order");--> statement-breakpoint
CREATE INDEX "outbound_stages_pipeline_idx" ON "outbound_stages" USING btree ("pipeline_id","sort_order");--> statement-breakpoint
CREATE INDEX "outbound_views_org_idx" ON "outbound_views" USING btree ("organization_id","sort_order");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_fields');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_fields');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_views');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_views');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_notes');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_notes');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_activity');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_activity');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_pipelines');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_pipelines');--> statement-breakpoint
SELECT app_add_audit_trigger('outbound_pipelines');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_stages');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_stages');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_deals');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_deals');--> statement-breakpoint
SELECT app_add_audit_trigger('outbound_deals');--> statement-breakpoint
-- Every outbound agency starts with one pipeline, and the deals already being tracked on prospects move into it.
INSERT INTO "outbound_pipelines" ("organization_id", "name") SELECT "id", 'Sales' FROM "organizations" WHERE 'agency' = ANY("industries");--> statement-breakpoint
INSERT INTO "outbound_stages" ("organization_id", "pipeline_id", "name", "color", "probability", "role", "sort_order")
SELECT p."organization_id", p."id", s.name, s.color, s.probability, s.role, s.sort_order FROM "outbound_pipelines" p
CROSS JOIN (VALUES ('Interested', '#3b82f6', 10, 'contacted', 0), ('Meeting booked', '#8b5cf6', 30, 'meeting', 1), ('Proposal sent', '#f59e0b', 60, 'proposal', 2)) AS s(name, color, probability, role, sort_order);--> statement-breakpoint
INSERT INTO "outbound_deals" ("organization_id", "prospect_id", "pipeline_id", "stage_id", "name", "status", "setup_fee_cents", "monthly_cents", "lost_reason", "owner_id", "stage_changed_at", "closed_at")
SELECT x."organization_id", x."id", p."id", s."id", x."company",
  CASE WHEN x."stage" IN ('won', 'lost') THEN x."stage" ELSE 'open' END, x."setup_fee_cents", x."monthly_cents", x."lost_reason", x."owner_id", x."updated_at",
  CASE WHEN x."stage" IN ('won', 'lost') THEN x."updated_at" END
FROM "outbound_prospects" x
JOIN "outbound_pipelines" p ON p."organization_id" = x."organization_id"
JOIN "outbound_stages" s ON s."pipeline_id" = p."id" AND s."role" = CASE WHEN x."stage" = 'meeting' THEN 'meeting' WHEN x."stage" IN ('proposal', 'won') THEN 'proposal' ELSE 'contacted' END
WHERE x."stage" IN ('meeting', 'proposal', 'won') OR x."setup_fee_cents" > 0 OR x."monthly_cents" > 0;
