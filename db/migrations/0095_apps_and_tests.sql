CREATE TABLE "outbound_page_tests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"page_id" uuid NOT NULL,
	"other_id" uuid,
	"views_a" integer DEFAULT 0 NOT NULL,
	"views_b" integer DEFAULT 0 NOT NULL,
	"started_at" timestamp with time zone,
	"ended_at" timestamp with time zone,
	"kept" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_apps" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"direction" text NOT NULL,
	"service" text,
	"secret" text,
	"key_version" integer DEFAULT 1 NOT NULL,
	"tag" text,
	"asked" boolean DEFAULT false NOT NULL,
	"used" integer DEFAULT 0 NOT NULL,
	"last_at" timestamp with time zone,
	"problem" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_submissions" ADD COLUMN "test_id" uuid;--> statement-breakpoint
ALTER TABLE "outbound_submissions" ADD COLUMN "side" text;--> statement-breakpoint
ALTER TABLE "outbound_page_tests" ADD CONSTRAINT "outbound_page_tests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_page_tests" ADD CONSTRAINT "outbound_page_tests_page_id_outbound_pages_id_fk" FOREIGN KEY ("page_id") REFERENCES "public"."outbound_pages"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_page_tests" ADD CONSTRAINT "outbound_page_tests_other_id_outbound_pages_id_fk" FOREIGN KEY ("other_id") REFERENCES "public"."outbound_pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_apps" ADD CONSTRAINT "outbound_apps_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_apps" ADD CONSTRAINT "outbound_apps_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_page_tests_open_uq" ON "outbound_page_tests" USING btree ("page_id") WHERE ended_at is null;--> statement-breakpoint
CREATE INDEX "outbound_page_tests_other_idx" ON "outbound_page_tests" USING btree ("other_id");--> statement-breakpoint
CREATE INDEX "outbound_page_tests_org_idx" ON "outbound_page_tests" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "outbound_apps_org_idx" ON "outbound_apps" USING btree ("organization_id");--> statement-breakpoint
ALTER TABLE "outbound_submissions" ADD CONSTRAINT "outbound_submissions_test_id_outbound_page_tests_id_fk" FOREIGN KEY ("test_id") REFERENCES "public"."outbound_page_tests"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_submissions_test_idx" ON "outbound_submissions" USING btree ("test_id");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_page_tests');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_apps');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_page_tests');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_apps');
