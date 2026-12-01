CREATE TYPE "public"."host_commission_type" AS ENUM('none', 'percent_gross', 'percent_net', 'flat_monthly');--> statement-breakpoint
CREATE TYPE "public"."machine_kind" AS ENUM('snack', 'drink', 'combo', 'coffee', 'fresh_food', 'rental_kiosk', 'other');--> statement-breakpoint
CREATE TYPE "public"."machine_status" AS ENUM('in_storage', 'deployed', 'maintenance', 'sold', 'retired');--> statement-breakpoint
CREATE TYPE "public"."host_payout_status" AS ENUM('draft', 'approved', 'paid', 'void');--> statement-breakpoint
CREATE TYPE "public"."machine_report_kind" AS ENUM('out_of_stock', 'lost_money', 'not_working', 'card_reader', 'damaged', 'rental_issue', 'request', 'other');--> statement-breakpoint
CREATE TYPE "public"."machine_revenue_channel" AS ENUM('cash', 'card', 'rental', 'other');--> statement-breakpoint
CREATE TYPE "public"."vending_route_status" AS ENUM('planned', 'in_progress', 'done');--> statement-breakpoint
CREATE TYPE "public"."vending_site_status" AS ENUM('prospect', 'active', 'removed');--> statement-breakpoint
CREATE TYPE "public"."stock_move_kind" AS ENUM('purchase', 'load', 'unload', 'spoilage', 'adjustment');--> statement-breakpoint
CREATE TABLE "host_payouts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"site_id" uuid NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"gross_cents" bigint NOT NULL,
	"fees_cents" bigint DEFAULT 0 NOT NULL,
	"product_cost_cents" bigint DEFAULT 0 NOT NULL,
	"tax_cents" bigint DEFAULT 0 NOT NULL,
	"net_cents" bigint NOT NULL,
	"commission_type" "host_commission_type" NOT NULL,
	"commission_bps" integer DEFAULT 0 NOT NULL,
	"amount_cents" bigint NOT NULL,
	"status" "host_payout_status" DEFAULT 'draft' NOT NULL,
	"paid_on" date,
	"method" text,
	"reference" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "machine_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"machine_id" uuid NOT NULL,
	"kind" "machine_report_kind" NOT NULL,
	"product_id" uuid,
	"slot_code" text,
	"message" text,
	"contact_name" text,
	"contact_phone" text,
	"contact_email" text,
	"refund_requested" boolean DEFAULT false NOT NULL,
	"amount_cents" bigint,
	"status" text DEFAULT 'open' NOT NULL,
	"resolution" text,
	"resolved_by" uuid,
	"resolved_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "machine_revenue" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"machine_id" uuid NOT NULL,
	"site_id" uuid,
	"channel" "machine_revenue_channel" NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"gross_cents" bigint NOT NULL,
	"fees_cents" bigint DEFAULT 0 NOT NULL,
	"transactions" integer,
	"units_lost" integer,
	"visit_id" uuid,
	"source" text DEFAULT 'manual' NOT NULL,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "machine_slots" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"machine_id" uuid NOT NULL,
	"code" text NOT NULL,
	"product_id" uuid,
	"capacity" integer DEFAULT 10 NOT NULL,
	"current_level" integer DEFAULT 0 NOT NULL,
	"price_cents" bigint,
	"sort_order" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "machine_visit_lines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"visit_id" uuid NOT NULL,
	"slot_id" uuid,
	"slot_code" text NOT NULL,
	"product_id" uuid,
	"previous_level" integer NOT NULL,
	"counted" integer NOT NULL,
	"removed" integer DEFAULT 0 NOT NULL,
	"added" integer DEFAULT 0 NOT NULL,
	"sold" integer DEFAULT 0 NOT NULL,
	"price_cents" bigint DEFAULT 0 NOT NULL,
	"unit_cost_cents" bigint DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "machine_visits" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"machine_id" uuid NOT NULL,
	"site_id" uuid,
	"user_id" uuid,
	"visited_at" timestamp with time zone DEFAULT now() NOT NULL,
	"expected_sales_cents" bigint DEFAULT 0 NOT NULL,
	"units_sold" integer DEFAULT 0 NOT NULL,
	"cost_of_sold_cents" bigint DEFAULT 0 NOT NULL,
	"cash_collected_cents" bigint DEFAULT 0 NOT NULL,
	"notes" text,
	"route_stop_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vending_route_stops" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"route_id" uuid NOT NULL,
	"machine_id" uuid NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"visit_id" uuid
);
--> statement-breakpoint
CREATE TABLE "stock_moves" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"product_id" uuid NOT NULL,
	"qty" integer NOT NULL,
	"kind" "stock_move_kind" NOT NULL,
	"unit_cost_cents" bigint,
	"machine_id" uuid,
	"visit_id" uuid,
	"note" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vending_machines" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"site_id" uuid,
	"code" text NOT NULL,
	"name" text NOT NULL,
	"kind" "machine_kind" DEFAULT 'snack' NOT NULL,
	"status" "machine_status" DEFAULT 'in_storage' NOT NULL,
	"make" text,
	"model" text,
	"serial" text,
	"payment_provider" text,
	"rental_capacity" integer,
	"purchase_cost_cents" bigint,
	"purchased_on" date,
	"installed_on" date,
	"public_token" text NOT NULL,
	"sold_to_customer_id" uuid,
	"sold_on" date,
	"sale_price_cents" bigint,
	"sale_invoice_id" uuid,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vending_products" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"sku" text,
	"category" text,
	"unit_cost_cents" bigint DEFAULT 0 NOT NULL,
	"default_price_cents" bigint DEFAULT 0 NOT NULL,
	"case_size" integer DEFAULT 1 NOT NULL,
	"reorder_point" integer DEFAULT 0 NOT NULL,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vending_routes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"date" date NOT NULL,
	"assigned_to" uuid,
	"status" "vending_route_status" DEFAULT 'planned' NOT NULL,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vending_sites" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"host_customer_id" uuid,
	"address_line1" text,
	"city" text,
	"province" text,
	"postal_code" text,
	"lat" double precision,
	"lng" double precision,
	"contact_name" text,
	"contact_phone" text,
	"contact_email" text,
	"access_notes" text,
	"status" "vending_site_status" DEFAULT 'active' NOT NULL,
	"commission_type" "host_commission_type" DEFAULT 'none' NOT NULL,
	"commission_bps" integer DEFAULT 0 NOT NULL,
	"flat_monthly_cents" bigint DEFAULT 0 NOT NULL,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "host_payouts" ADD CONSTRAINT "host_payouts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_payouts" ADD CONSTRAINT "host_payouts_site_id_vending_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."vending_sites"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "host_payouts" ADD CONSTRAINT "host_payouts_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_reports" ADD CONSTRAINT "machine_reports_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_reports" ADD CONSTRAINT "machine_reports_machine_id_vending_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."vending_machines"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_reports" ADD CONSTRAINT "machine_reports_product_id_vending_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."vending_products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_reports" ADD CONSTRAINT "machine_reports_resolved_by_user_id_fk" FOREIGN KEY ("resolved_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_revenue" ADD CONSTRAINT "machine_revenue_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_revenue" ADD CONSTRAINT "machine_revenue_machine_id_vending_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."vending_machines"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_revenue" ADD CONSTRAINT "machine_revenue_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_slots" ADD CONSTRAINT "machine_slots_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_slots" ADD CONSTRAINT "machine_slots_machine_id_vending_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."vending_machines"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_slots" ADD CONSTRAINT "machine_slots_product_id_vending_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."vending_products"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_visit_lines" ADD CONSTRAINT "machine_visit_lines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_visit_lines" ADD CONSTRAINT "machine_visit_lines_visit_id_machine_visits_id_fk" FOREIGN KEY ("visit_id") REFERENCES "public"."machine_visits"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_visits" ADD CONSTRAINT "machine_visits_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_visits" ADD CONSTRAINT "machine_visits_machine_id_vending_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."vending_machines"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "machine_visits" ADD CONSTRAINT "machine_visits_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vending_route_stops" ADD CONSTRAINT "vending_route_stops_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vending_route_stops" ADD CONSTRAINT "vending_route_stops_route_id_vending_routes_id_fk" FOREIGN KEY ("route_id") REFERENCES "public"."vending_routes"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vending_route_stops" ADD CONSTRAINT "vending_route_stops_machine_id_vending_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."vending_machines"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_product_id_vending_products_id_fk" FOREIGN KEY ("product_id") REFERENCES "public"."vending_products"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_machine_id_vending_machines_id_fk" FOREIGN KEY ("machine_id") REFERENCES "public"."vending_machines"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "stock_moves" ADD CONSTRAINT "stock_moves_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vending_machines" ADD CONSTRAINT "vending_machines_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vending_machines" ADD CONSTRAINT "vending_machines_site_id_vending_sites_id_fk" FOREIGN KEY ("site_id") REFERENCES "public"."vending_sites"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vending_machines" ADD CONSTRAINT "vending_machines_sold_to_customer_id_customers_id_fk" FOREIGN KEY ("sold_to_customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vending_machines" ADD CONSTRAINT "vending_machines_sale_invoice_id_invoices_id_fk" FOREIGN KEY ("sale_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vending_products" ADD CONSTRAINT "vending_products_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vending_routes" ADD CONSTRAINT "vending_routes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vending_routes" ADD CONSTRAINT "vending_routes_assigned_to_user_id_fk" FOREIGN KEY ("assigned_to") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vending_routes" ADD CONSTRAINT "vending_routes_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vending_sites" ADD CONSTRAINT "vending_sites_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vending_sites" ADD CONSTRAINT "vending_sites_host_customer_id_customers_id_fk" FOREIGN KEY ("host_customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "host_payouts_site_idx" ON "host_payouts" USING btree ("organization_id","site_id","period_end");--> statement-breakpoint
CREATE INDEX "machine_reports_org_status_idx" ON "machine_reports" USING btree ("organization_id","status","created_at");--> statement-breakpoint
CREATE INDEX "machine_revenue_machine_idx" ON "machine_revenue" USING btree ("organization_id","machine_id","period_end");--> statement-breakpoint
CREATE INDEX "machine_revenue_site_idx" ON "machine_revenue" USING btree ("site_id","period_end");--> statement-breakpoint
CREATE UNIQUE INDEX "machine_slots_machine_code_uq" ON "machine_slots" USING btree ("machine_id","code");--> statement-breakpoint
CREATE INDEX "machine_visits_machine_idx" ON "machine_visits" USING btree ("machine_id","visited_at");--> statement-breakpoint
CREATE UNIQUE INDEX "vending_route_stops_uq" ON "vending_route_stops" USING btree ("route_id","machine_id");--> statement-breakpoint
CREATE INDEX "stock_moves_product_idx" ON "stock_moves" USING btree ("organization_id","product_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vending_machines_org_code_uq" ON "vending_machines" USING btree ("organization_id","code");--> statement-breakpoint
CREATE UNIQUE INDEX "vending_machines_token_uq" ON "vending_machines" USING btree ("public_token");--> statement-breakpoint
CREATE INDEX "vending_machines_site_idx" ON "vending_machines" USING btree ("site_id");--> statement-breakpoint
CREATE INDEX "vending_products_org_idx" ON "vending_products" USING btree ("organization_id","name");--> statement-breakpoint
CREATE INDEX "vending_sites_org_idx" ON "vending_sites" USING btree ("organization_id","name");