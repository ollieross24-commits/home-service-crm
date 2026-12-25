CREATE TABLE "outbound_sites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"host" text NOT NULL,
	"home" text DEFAULT 'nothing' NOT NULL,
	"home_page_id" uuid,
	"verified_at" timestamp with time zone,
	"problem" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_sites" ADD CONSTRAINT "outbound_sites_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_sites" ADD CONSTRAINT "outbound_sites_home_page_id_outbound_pages_id_fk" FOREIGN KEY ("home_page_id") REFERENCES "public"."outbound_pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_sites_org_uq" ON "outbound_sites" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_sites_host_uq" ON "outbound_sites" USING btree ("host");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_sites');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_sites');
