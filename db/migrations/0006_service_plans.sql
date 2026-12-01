CREATE TYPE "public"."agreement_status" AS ENUM('pending', 'signed', 'void');--> statement-breakpoint
CREATE TYPE "public"."interval_unit" AS ENUM('days', 'weeks', 'months');--> statement-breakpoint
CREATE TYPE "public"."plan_billing" AS ENUM('per_visit', 'upfront');--> statement-breakpoint
CREATE TYPE "public"."plan_frequency" AS ENUM('monthly', 'biweekly', 'quarterly', 'three_per_year', 'twice_per_year', 'annually', 'custom');--> statement-breakpoint
CREATE TYPE "public"."plan_status" AS ENUM('draft', 'pending_signature', 'active', 'cancelled', 'expired', 'renewed');--> statement-breakpoint
CREATE TYPE "public"."visit_status" AS ENUM('upcoming', 'job_created', 'completed', 'skipped', 'cancelled');--> statement-breakpoint
CREATE TABLE "agreement_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"body" text NOT NULL,
	"version" integer DEFAULT 1 NOT NULL,
	"is_default" boolean DEFAULT false NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "agreements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"template_id" uuid,
	"template_version" integer,
	"rendered_body" text NOT NULL,
	"body_hash" text NOT NULL,
	"status" "agreement_status" DEFAULT 'pending' NOT NULL,
	"signature_id" uuid,
	"signed_offline" boolean DEFAULT false NOT NULL,
	"signed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_plan_items" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"service_id" uuid,
	"name" text NOT NULL,
	"description" text,
	"quantity" numeric(12, 2) DEFAULT 1 NOT NULL,
	"unit_price_cents" bigint NOT NULL,
	"tax_rate_bps" integer,
	"duration_minutes" integer,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_plan_visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"plan_id" uuid NOT NULL,
	"visit_number" integer NOT NULL,
	"due_on" date NOT NULL,
	"status" "visit_status" DEFAULT 'upcoming' NOT NULL,
	"job_id" uuid,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "service_plans" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"customer_id" uuid NOT NULL,
	"address_id" uuid,
	"name" text NOT NULL,
	"status" "plan_status" DEFAULT 'draft' NOT NULL,
	"frequency" "plan_frequency" NOT NULL,
	"custom_every" integer,
	"custom_unit" interval_unit,
	"start_date" date NOT NULL,
	"term_months" integer DEFAULT 12 NOT NULL,
	"end_date" date NOT NULL,
	"per_visit_subtotal_cents" bigint DEFAULT 0 NOT NULL,
	"per_visit_tax_cents" bigint DEFAULT 0 NOT NULL,
	"discount_percent" numeric(5, 2) DEFAULT 0 NOT NULL,
	"visits_per_term" integer DEFAULT 0 NOT NULL,
	"contract_value_cents" bigint DEFAULT 0 NOT NULL,
	"visit_duration_minutes" integer DEFAULT 120 NOT NULL,
	"billing" "plan_billing" DEFAULT 'per_visit' NOT NULL,
	"auto_renew" boolean DEFAULT true NOT NULL,
	"renewal_notice_days" integer DEFAULT 30 NOT NULL,
	"renewal_reminder_sent_at" timestamp with time zone,
	"preferred_crew_id" uuid,
	"notes" text,
	"public_token" text NOT NULL,
	"sent_at" timestamp with time zone,
	"signed_at" timestamp with time zone,
	"activated_at" timestamp with time zone,
	"cancelled_at" timestamp with time zone,
	"cancel_reason" text,
	"renewed_from_id" uuid,
	"renewed_to_id" uuid,
	"salesperson_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone,
	CONSTRAINT "service_plans_public_token_unique" UNIQUE("public_token")
);
--> statement-breakpoint
ALTER TABLE "agreement_templates" ADD CONSTRAINT "agreement_templates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_plan_id_service_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."service_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_template_id_agreement_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."agreement_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "agreements" ADD CONSTRAINT "agreements_signature_id_signatures_id_fk" FOREIGN KEY ("signature_id") REFERENCES "public"."signatures"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_plan_items" ADD CONSTRAINT "service_plan_items_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_plan_items" ADD CONSTRAINT "service_plan_items_plan_id_service_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."service_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_plan_items" ADD CONSTRAINT "service_plan_items_service_id_services_id_fk" FOREIGN KEY ("service_id") REFERENCES "public"."services"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_plan_visits" ADD CONSTRAINT "service_plan_visits_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_plan_visits" ADD CONSTRAINT "service_plan_visits_plan_id_service_plans_id_fk" FOREIGN KEY ("plan_id") REFERENCES "public"."service_plans"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_plan_visits" ADD CONSTRAINT "service_plan_visits_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_plans" ADD CONSTRAINT "service_plans_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_plans" ADD CONSTRAINT "service_plans_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_plans" ADD CONSTRAINT "service_plans_address_id_addresses_id_fk" FOREIGN KEY ("address_id") REFERENCES "public"."addresses"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_plans" ADD CONSTRAINT "service_plans_preferred_crew_id_crews_id_fk" FOREIGN KEY ("preferred_crew_id") REFERENCES "public"."crews"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_plans" ADD CONSTRAINT "service_plans_salesperson_id_user_id_fk" FOREIGN KEY ("salesperson_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_plans" ADD CONSTRAINT "service_plans_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "agreements_plan_idx" ON "agreements" USING btree ("plan_id");--> statement-breakpoint
CREATE INDEX "service_plan_items_plan_idx" ON "service_plan_items" USING btree ("plan_id");--> statement-breakpoint
CREATE UNIQUE INDEX "service_plan_visits_plan_number_uq" ON "service_plan_visits" USING btree ("plan_id","visit_number");--> statement-breakpoint
CREATE UNIQUE INDEX "service_plan_visits_job_uq" ON "service_plan_visits" USING btree ("job_id");--> statement-breakpoint
CREATE INDEX "service_plan_visits_due_idx" ON "service_plan_visits" USING btree ("organization_id","status","due_on");--> statement-breakpoint
CREATE UNIQUE INDEX "service_plans_org_number_uq" ON "service_plans" USING btree ("organization_id","number");--> statement-breakpoint
CREATE UNIQUE INDEX "service_plans_renewed_from_uq" ON "service_plans" USING btree ("renewed_from_id");--> statement-breakpoint
CREATE INDEX "service_plans_org_status_idx" ON "service_plans" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "service_plans_customer_idx" ON "service_plans" USING btree ("organization_id","customer_id");--> statement-breakpoint
CREATE INDEX "service_plans_end_idx" ON "service_plans" USING btree ("organization_id","end_date");