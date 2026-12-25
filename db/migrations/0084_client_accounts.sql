CREATE TABLE "client_accounts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"client_org_id" uuid NOT NULL,
	"plan_id" uuid,
	"plan_name" text NOT NULL,
	"price_cents" integer NOT NULL,
	"setup_cents" integer DEFAULT 0 NOT NULL,
	"setup_paid_at" timestamp with time zone,
	"trial_days" integer DEFAULT 0 NOT NULL,
	"max_people" integer,
	"includes" text[] DEFAULT '{}' NOT NULL,
	"started_at" timestamp with time zone,
	"owner_name" text,
	"owner_email" text,
	"prospect_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"blurb" text,
	"price_cents" integer NOT NULL,
	"setup_cents" integer DEFAULT 0 NOT NULL,
	"trial_days" integer DEFAULT 14 NOT NULL,
	"max_people" integer,
	"includes" text[] DEFAULT '{}' NOT NULL,
	"template_id" uuid,
	"slug" text NOT NULL,
	"self_serve" boolean DEFAULT false NOT NULL,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "client_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"source_org_id" uuid,
	"data" jsonb NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "client_accounts" ADD CONSTRAINT "client_accounts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_accounts" ADD CONSTRAINT "client_accounts_client_org_id_organizations_id_fk" FOREIGN KEY ("client_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_accounts" ADD CONSTRAINT "client_accounts_plan_id_client_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."client_plans"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_accounts" ADD CONSTRAINT "client_accounts_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_accounts" ADD CONSTRAINT "client_accounts_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_plans" ADD CONSTRAINT "client_plans_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_plans" ADD CONSTRAINT "client_plans_template_id_client_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."client_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_templates" ADD CONSTRAINT "client_templates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_templates" ADD CONSTRAINT "client_templates_source_org_id_organizations_id_fk" FOREIGN KEY ("source_org_id") REFERENCES "public"."organizations"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "client_templates" ADD CONSTRAINT "client_templates_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "client_accounts_client_uq" ON "client_accounts" USING btree ("client_org_id");--> statement-breakpoint
CREATE INDEX "client_accounts_org_idx" ON "client_accounts" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "client_plans_slug_uq" ON "client_plans" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "client_plans_org_idx" ON "client_plans" USING btree ("organization_id");--> statement-breakpoint
SELECT app_enable_tenant_rls('client_templates');--> statement-breakpoint
SELECT app_enable_tenant_rls('client_plans');--> statement-breakpoint
SELECT app_enable_tenant_rls('client_accounts');--> statement-breakpoint
SELECT app_add_updated_at_trigger('client_templates');--> statement-breakpoint
SELECT app_add_updated_at_trigger('client_plans');--> statement-breakpoint
SELECT app_add_updated_at_trigger('client_accounts');
