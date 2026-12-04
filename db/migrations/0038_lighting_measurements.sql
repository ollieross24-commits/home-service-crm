CREATE TABLE "light_measurements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"customer_id" uuid,
	"lead_id" uuid,
	"address_id" uuid,
	"label" text NOT NULL,
	"lat" double precision,
	"lng" double precision,
	"product" text DEFAULT 'seasonal' NOT NULL,
	"storeys" integer DEFAULT 1 NOT NULL,
	"runs" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"quote" jsonb,
	"imagery" text DEFAULT 'esri' NOT NULL,
	"estimate_id" uuid,
	"notes" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "platform_usage" (
	"key" text NOT NULL,
	"period" text NOT NULL,
	"count" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "platform_usage_key_period_pk" PRIMARY KEY("key","period")
);
--> statement-breakpoint
ALTER TABLE "light_measurements" ADD CONSTRAINT "light_measurements_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "light_measurements" ADD CONSTRAINT "light_measurements_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "light_measurements" ADD CONSTRAINT "light_measurements_lead_id_leads_id_fk" FOREIGN KEY ("lead_id") REFERENCES "public"."leads"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "light_measurements" ADD CONSTRAINT "light_measurements_address_id_addresses_id_fk" FOREIGN KEY ("address_id") REFERENCES "public"."addresses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "light_measurements" ADD CONSTRAINT "light_measurements_estimate_id_estimates_id_fk" FOREIGN KEY ("estimate_id") REFERENCES "public"."estimates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "light_measurements" ADD CONSTRAINT "light_measurements_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "light_measurements_org_idx" ON "light_measurements" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "light_measurements_customer_idx" ON "light_measurements" USING btree ("customer_id");