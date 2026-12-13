CREATE TABLE "snow_clients" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"address_id" uuid,
	"contract" text DEFAULT 'per_visit' NOT NULL,
	"price_cents" integer DEFAULT 0 NOT NULL,
	"what" text,
	"minutes" integer DEFAULT 20 NOT NULL,
	"billed_season" text,
	"active" boolean DEFAULT true NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "snow_clients" ADD CONSTRAINT "snow_clients_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snow_clients" ADD CONSTRAINT "snow_clients_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "snow_clients" ADD CONSTRAINT "snow_clients_address_id_addresses_id_fk" FOREIGN KEY ("address_id") REFERENCES "public"."addresses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "snow_clients_org_idx" ON "snow_clients" USING btree ("organization_id","active");--> statement-breakpoint
CREATE INDEX "snow_clients_customer_idx" ON "snow_clients" USING btree ("customer_id");--> statement-breakpoint
SELECT app_enable_tenant_rls('snow_clients');--> statement-breakpoint
SELECT app_add_updated_at_trigger('snow_clients');--> statement-breakpoint
SELECT app_add_audit_trigger('snow_clients');
