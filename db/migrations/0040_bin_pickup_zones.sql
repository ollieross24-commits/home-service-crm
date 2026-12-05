CREATE TABLE "bin_pickup_zones" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"weekday" smallint,
	"every_other_week" boolean DEFAULT false NOT NULL,
	"anchor_date" date,
	"shape" jsonb,
	"streets" jsonb,
	"dates" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"exceptions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"color" text DEFAULT '#16a34a' NOT NULL,
	"source" text DEFAULT 'drawn' NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "bin_pickup_zones" ADD CONSTRAINT "bin_pickup_zones_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bin_pickup_zones_org_idx" ON "bin_pickup_zones" USING btree ("organization_id");