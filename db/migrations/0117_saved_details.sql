CREATE TABLE "outbound_saved" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"key" text NOT NULL,
	"value" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_submissions" ADD COLUMN "points" integer;--> statement-breakpoint
ALTER TABLE "outbound_saved" ADD CONSTRAINT "outbound_saved_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_saved_key_uq" ON "outbound_saved" USING btree ("organization_id","key");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_saved');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_saved');
