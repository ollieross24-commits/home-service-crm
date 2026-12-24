CREATE TABLE "outbound_images" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"type" text NOT NULL,
	"data" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_page_days" (
	"organization_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"day" date NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "outbound_page_days_page_id_day_pk" PRIMARY KEY("page_id","day")
);
--> statement-breakpoint
CREATE TABLE "outbound_pages" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text DEFAULT 'page' NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"blocks" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"form" jsonb NOT NULL,
	"style" jsonb NOT NULL,
	"live" boolean DEFAULT false NOT NULL,
	"listed" boolean DEFAULT false NOT NULL,
	"description" text,
	"pixel_id" text,
	"tag" text,
	"list_id" uuid,
	"owner_id" uuid,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_submissions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"prospect_id" uuid,
	"answers" jsonb NOT NULL,
	"came_from" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_new" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_images" ADD CONSTRAINT "outbound_images_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_page_days" ADD CONSTRAINT "outbound_page_days_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_page_days" ADD CONSTRAINT "outbound_page_days_page_id_outbound_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."outbound_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_pages" ADD CONSTRAINT "outbound_pages_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_pages" ADD CONSTRAINT "outbound_pages_list_id_outbound_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."outbound_lists"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_pages" ADD CONSTRAINT "outbound_pages_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_pages" ADD CONSTRAINT "outbound_pages_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_submissions" ADD CONSTRAINT "outbound_submissions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_submissions" ADD CONSTRAINT "outbound_submissions_page_id_outbound_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."outbound_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_submissions" ADD CONSTRAINT "outbound_submissions_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_images_org_idx" ON "outbound_images" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_pages_slug_uq" ON "outbound_pages" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "outbound_pages_org_idx" ON "outbound_pages" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "outbound_submissions_page_idx" ON "outbound_submissions" USING btree ("page_id","created_at");--> statement-breakpoint
CREATE INDEX "outbound_submissions_prospect_idx" ON "outbound_submissions" USING btree ("prospect_id");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_pages');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_page_days');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_submissions');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_images');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_pages');
