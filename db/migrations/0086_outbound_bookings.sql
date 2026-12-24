CREATE TABLE "outbound_booking_types" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"key" text NOT NULL,
	"description" text,
	"minutes" integer DEFAULT 30 NOT NULL,
	"step_minutes" integer DEFAULT 30 NOT NULL,
	"how" text DEFAULT 'phone' NOT NULL,
	"place" text,
	"host_ids" uuid[] NOT NULL,
	"hours" jsonb NOT NULL,
	"buffer_minutes" integer DEFAULT 0 NOT NULL,
	"notice_hours" integer DEFAULT 4 NOT NULL,
	"horizon_days" integer DEFAULT 30 NOT NULL,
	"daily_max" integer,
	"questions" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"reminders" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_bookings" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"type_id" uuid,
	"prospect_id" uuid,
	"host_id" uuid,
	"title" text NOT NULL,
	"starts_at" timestamp with time zone NOT NULL,
	"ends_at" timestamp with time zone NOT NULL,
	"how" text DEFAULT 'phone' NOT NULL,
	"place" text,
	"guest_timezone" text,
	"status" text DEFAULT 'booked' NOT NULL,
	"answers" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"text_ok" boolean DEFAULT false NOT NULL,
	"source" text DEFAULT 'page' NOT NULL,
	"cancel_reason" text,
	"moved" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_messages" ADD COLUMN "booking_id" uuid;--> statement-breakpoint
ALTER TABLE "outbound_booking_types" ADD CONSTRAINT "outbound_booking_types_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_bookings" ADD CONSTRAINT "outbound_bookings_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_bookings" ADD CONSTRAINT "outbound_bookings_type_id_outbound_booking_types_id_fk" FOREIGN KEY ("type_id") REFERENCES "public"."outbound_booking_types"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_bookings" ADD CONSTRAINT "outbound_bookings_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_bookings" ADD CONSTRAINT "outbound_bookings_host_id_user_id_fk" FOREIGN KEY ("host_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_booking_types_slug_uq" ON "outbound_booking_types" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_booking_types_key_uq" ON "outbound_booking_types" USING btree ("organization_id","key");--> statement-breakpoint
CREATE INDEX "outbound_bookings_org_idx" ON "outbound_bookings" USING btree ("organization_id","starts_at");--> statement-breakpoint
CREATE INDEX "outbound_bookings_host_idx" ON "outbound_bookings" USING btree ("host_id","starts_at");--> statement-breakpoint
CREATE INDEX "outbound_bookings_prospect_idx" ON "outbound_bookings" USING btree ("prospect_id");--> statement-breakpoint
ALTER TABLE "outbound_messages" ADD CONSTRAINT "outbound_messages_booking_id_outbound_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."outbound_bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_messages_booking_idx" ON "outbound_messages" USING btree ("booking_id");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_booking_types');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_booking_types');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_bookings');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_bookings');--> statement-breakpoint
ALTER TABLE "outbound_bookings" ADD CONSTRAINT "outbound_bookings_time_order" CHECK (ends_at > starts_at);--> statement-breakpoint
ALTER TABLE "outbound_bookings" ADD CONSTRAINT "outbound_bookings_no_overlap" EXCLUDE USING gist (host_id WITH =, tstzrange(starts_at, ends_at) WITH &&) WHERE (status IN ('booked', 'blocked'));
