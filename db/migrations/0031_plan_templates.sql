CREATE TABLE "plan_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"description" text,
	"frequency" "plan_frequency" NOT NULL,
	"custom_every" integer,
	"custom_unit" interval_unit,
	"term_months" integer DEFAULT 12 NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"discount_percent" numeric(5, 2) DEFAULT 0 NOT NULL,
	"billing" "plan_billing" DEFAULT 'per_visit' NOT NULL,
	"auto_renew" boolean DEFAULT true NOT NULL,
	"renewal_notice_days" integer DEFAULT 30 NOT NULL,
	"notes" text,
	"agreement_template_id" uuid,
	"archived_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "plan_templates" ADD CONSTRAINT "plan_templates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "plan_templates" ADD CONSTRAINT "plan_templates_agreement_template_id_agreement_templates_id_fk" FOREIGN KEY ("agreement_template_id") REFERENCES "public"."agreement_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
SELECT app_enable_tenant_rls('plan_templates');
--> statement-breakpoint
SELECT app_add_updated_at_trigger('plan_templates');
