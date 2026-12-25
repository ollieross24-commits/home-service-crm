CREATE TABLE "outbound_coupons" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"code" text NOT NULL,
	"percent" integer,
	"amount_cents" bigint,
	"product_id" uuid,
	"max_uses" integer,
	"ends_on" date,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_orders" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"number" integer,
	"status" text DEFAULT 'pending' NOT NULL,
	"lines" jsonb NOT NULL,
	"coupon_id" uuid,
	"coupon_code" text,
	"currency" text NOT NULL,
	"items_cents" bigint NOT NULL,
	"discount_cents" bigint DEFAULT 0 NOT NULL,
	"shipping_cents" bigint DEFAULT 0 NOT NULL,
	"tax_cents" bigint DEFAULT 0 NOT NULL,
	"total_cents" bigint NOT NULL,
	"name" text NOT NULL,
	"email" text NOT NULL,
	"phone" text,
	"company" text,
	"ship_to" jsonb,
	"prospect_id" uuid,
	"invoice_id" uuid,
	"places" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"checkout_ref" text,
	"provider_account" text,
	"expires_at" timestamp with time zone NOT NULL,
	"paid_at" timestamp with time zone,
	"shipped_at" timestamp with time zone,
	"problem" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"slug" text NOT NULL,
	"summary" text,
	"body" text DEFAULT '' NOT NULL,
	"image_id" uuid,
	"image_alt" text,
	"price_cents" bigint NOT NULL,
	"taxable" boolean DEFAULT true NOT NULL,
	"ships" boolean DEFAULT false NOT NULL,
	"stock" integer,
	"live" boolean DEFAULT false NOT NULL,
	"listed" boolean DEFAULT true NOT NULL,
	"thanks" text,
	"link" text,
	"link_label" text,
	"course_id" uuid,
	"booking_id" uuid,
	"tag" text,
	"addon_id" uuid,
	"addon_text" text,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_shops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"title" text NOT NULL,
	"slug" text NOT NULL,
	"intro" text,
	"style" jsonb NOT NULL,
	"live" boolean DEFAULT false NOT NULL,
	"shipping_cents" bigint DEFAULT 0 NOT NULL,
	"terms" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_coupons" ADD CONSTRAINT "outbound_coupons_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_coupons" ADD CONSTRAINT "outbound_coupons_product_id_outbound_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."outbound_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_orders" ADD CONSTRAINT "outbound_orders_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_orders" ADD CONSTRAINT "outbound_orders_coupon_id_outbound_coupons_id_fk" FOREIGN KEY ("coupon_id") REFERENCES "public"."outbound_coupons"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_orders" ADD CONSTRAINT "outbound_orders_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_orders" ADD CONSTRAINT "outbound_orders_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_products" ADD CONSTRAINT "outbound_products_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_products" ADD CONSTRAINT "outbound_products_image_id_outbound_images_id_fk" FOREIGN KEY ("image_id") REFERENCES "public"."outbound_images"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_products" ADD CONSTRAINT "outbound_products_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_products" ADD CONSTRAINT "outbound_products_booking_id_outbound_booking_types_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."outbound_booking_types"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_products" ADD CONSTRAINT "outbound_products_addon_id_outbound_products_id_fk" FOREIGN KEY ("addon_id") REFERENCES "public"."outbound_products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_products" ADD CONSTRAINT "outbound_products_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_shops" ADD CONSTRAINT "outbound_shops_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_coupons_code_uq" ON "outbound_coupons" USING btree ("organization_id","code");--> statement-breakpoint
CREATE INDEX "outbound_orders_org_idx" ON "outbound_orders" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "outbound_orders_waiting_idx" ON "outbound_orders" USING btree ("status","expires_at");--> statement-breakpoint
CREATE INDEX "outbound_orders_prospect_idx" ON "outbound_orders" USING btree ("prospect_id");--> statement-breakpoint
CREATE INDEX "outbound_orders_coupon_idx" ON "outbound_orders" USING btree ("coupon_id");--> statement-breakpoint
CREATE INDEX "outbound_orders_invoice_idx" ON "outbound_orders" USING btree ("invoice_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_products_slug_uq" ON "outbound_products" USING btree ("organization_id","slug");--> statement-breakpoint
CREATE INDEX "outbound_products_org_idx" ON "outbound_products" USING btree ("organization_id","sort_order");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_shops_org_uq" ON "outbound_shops" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_shops_slug_uq" ON "outbound_shops" USING btree ("slug");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_shops');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_products');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_coupons');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_orders');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_shops');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_products');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_coupons');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_orders');
