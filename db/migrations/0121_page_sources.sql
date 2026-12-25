CREATE TABLE "outbound_page_sources" (
	"organization_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"day" date NOT NULL,
	"source" text NOT NULL,
	"phone" boolean NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	"starts" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "outbound_page_sources_page_id_day_source_phone_pk" PRIMARY KEY("page_id","day","source","phone")
);
--> statement-breakpoint
ALTER TABLE "outbound_submissions" ADD COLUMN "via" text;--> statement-breakpoint
ALTER TABLE "outbound_submissions" ADD COLUMN "phone" boolean;--> statement-breakpoint
ALTER TABLE "outbound_page_sources" ADD CONSTRAINT "outbound_page_sources_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_page_sources" ADD CONSTRAINT "outbound_page_sources_page_id_outbound_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."outbound_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_page_sources');
