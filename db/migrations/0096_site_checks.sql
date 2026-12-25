CREATE TABLE "outbound_site_checks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"url" text NOT NULL,
	"result" jsonb,
	"problem" text,
	"loose" boolean DEFAULT false NOT NULL,
	"opens" integer DEFAULT 0 NOT NULL,
	"opened_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_site_checks" ADD CONSTRAINT "outbound_site_checks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_site_checks" ADD CONSTRAINT "outbound_site_checks_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_site_checks" ADD CONSTRAINT "outbound_site_checks_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_site_checks_prospect_idx" ON "outbound_site_checks" USING btree ("prospect_id","created_at");--> statement-breakpoint
CREATE INDEX "outbound_site_checks_org_idx" ON "outbound_site_checks" USING btree ("organization_id","created_at");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_site_checks');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_site_checks');
