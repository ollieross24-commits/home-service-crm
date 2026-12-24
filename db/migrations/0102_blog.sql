CREATE TABLE "outbound_blogs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"intro" text,
	"style" jsonb NOT NULL,
	"next_page_id" uuid,
	"booking_id" uuid,
	"next_title" text,
	"next_body" text,
	"next_button" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_post_days" (
	"organization_id" uuid NOT NULL,
	"post_id" uuid NOT NULL,
	"day" date NOT NULL,
	"views" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "outbound_post_days_post_id_day_pk" PRIMARY KEY("post_id","day")
);
--> statement-breakpoint
CREATE TABLE "outbound_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"old_slugs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"summary" text,
	"body" text DEFAULT '' NOT NULL,
	"cover_id" uuid,
	"cover_alt" text,
	"topic" text,
	"author" text,
	"published_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_blogs" ADD CONSTRAINT "outbound_blogs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_blogs" ADD CONSTRAINT "outbound_blogs_next_page_id_outbound_pages_id_fk" FOREIGN KEY ("next_page_id") REFERENCES "public"."outbound_pages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_blogs" ADD CONSTRAINT "outbound_blogs_booking_id_outbound_booking_types_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."outbound_booking_types"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_post_days" ADD CONSTRAINT "outbound_post_days_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_post_days" ADD CONSTRAINT "outbound_post_days_post_id_outbound_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."outbound_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_posts" ADD CONSTRAINT "outbound_posts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_posts" ADD CONSTRAINT "outbound_posts_cover_id_outbound_images_id_fk" FOREIGN KEY ("cover_id") REFERENCES "public"."outbound_images"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_posts" ADD CONSTRAINT "outbound_posts_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_blogs_org_uq" ON "outbound_blogs" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_blogs_slug_uq" ON "outbound_blogs" USING btree ("slug");--> statement-breakpoint
CREATE INDEX "outbound_post_days_org_idx" ON "outbound_post_days" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_posts_slug_uq" ON "outbound_posts" USING btree ("organization_id","slug");--> statement-breakpoint
CREATE INDEX "outbound_posts_org_idx" ON "outbound_posts" USING btree ("organization_id","published_at");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_blogs');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_posts');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_post_days');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_blogs');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_posts');
