CREATE TABLE "calendar_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"url" text NOT NULL,
	"host" text NOT NULL,
	"name" text,
	"busy" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"unread" integer DEFAULT 0 NOT NULL,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone DEFAULT now() NOT NULL,
	"error" text,
	"told_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "calendar_links" ADD CONSTRAINT "calendar_links_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "calendar_links" ADD CONSTRAINT "calendar_links_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "calendar_links_user_idx" ON "calendar_links" USING btree ("user_id");--> statement-breakpoint
CREATE INDEX "calendar_links_org_idx" ON "calendar_links" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "calendar_links_checked_idx" ON "calendar_links" USING btree ("checked_at");--> statement-breakpoint
SELECT app_enable_tenant_rls('calendar_links');--> statement-breakpoint
SELECT app_add_updated_at_trigger('calendar_links');