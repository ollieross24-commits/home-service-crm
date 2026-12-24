CREATE TABLE "outbound_subscriptions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"order_id" uuid NOT NULL,
	"prospect_id" uuid,
	"line" jsonb NOT NULL,
	"every" text NOT NULL,
	"payments" integer,
	"currency" text NOT NULL,
	"items_cents" bigint NOT NULL,
	"total_cents" bigint NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"paid_count" integer DEFAULT 0 NOT NULL,
	"paid_until" timestamp with time zone,
	"stopping" boolean DEFAULT false NOT NULL,
	"ended_at" timestamp with time zone,
	"provider_ref" text NOT NULL,
	"provider_customer_ref" text,
	"provider_account" text,
	"told_bill_ref" text,
	"reminded_for" timestamp with time zone,
	"checked_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "course_members" ADD COLUMN "ended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outbound_orders" ADD COLUMN "subscription_id" uuid;--> statement-breakpoint
ALTER TABLE "outbound_orders" ADD COLUMN "renewal" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_orders" ADD COLUMN "bill_ref" text;--> statement-breakpoint
ALTER TABLE "outbound_products" ADD COLUMN "every" text;--> statement-breakpoint
ALTER TABLE "outbound_products" ADD COLUMN "payments" integer;--> statement-breakpoint
ALTER TABLE "outbound_subscriptions" ADD CONSTRAINT "outbound_subscriptions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_subscriptions" ADD CONSTRAINT "outbound_subscriptions_order_id_outbound_orders_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."outbound_orders"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_subscriptions" ADD CONSTRAINT "outbound_subscriptions_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_subscriptions_ref_uq" ON "outbound_subscriptions" USING btree ("provider_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_subscriptions_order_uq" ON "outbound_subscriptions" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "outbound_subscriptions_org_idx" ON "outbound_subscriptions" USING btree ("organization_id","status");--> statement-breakpoint
CREATE INDEX "outbound_subscriptions_check_idx" ON "outbound_subscriptions" USING btree ("status","checked_at");--> statement-breakpoint
CREATE INDEX "outbound_subscriptions_prospect_idx" ON "outbound_subscriptions" USING btree ("prospect_id");--> statement-breakpoint
ALTER TABLE "outbound_orders" ADD CONSTRAINT "outbound_orders_subscription_id_outbound_subscriptions_id_fk" FOREIGN KEY ("subscription_id") REFERENCES "public"."outbound_subscriptions"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_orders_subscription_idx" ON "outbound_orders" USING btree ("subscription_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_orders_bill_uq" ON "outbound_orders" USING btree ("bill_ref");--> statement-breakpoint
ALTER TABLE "outbound_products" ADD CONSTRAINT "outbound_products_every_ck" CHECK ("every" IS NULL AND "payments" IS NULL OR "every" IN ('month', 'year') AND ("payments" IS NULL OR "payments" BETWEEN 2 AND 60));--> statement-breakpoint
ALTER TABLE "outbound_subscriptions" ADD CONSTRAINT "outbound_subscriptions_status_ck" CHECK ("status" IN ('active', 'late', 'ended'));--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_subscriptions');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_subscriptions');
