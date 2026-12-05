CREATE TABLE "light_installs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"customer_id" uuid NOT NULL,
	"address_id" uuid,
	"kind" text DEFAULT 'seasonal' NOT NULL,
	"season" integer NOT NULL,
	"install_job_id" uuid,
	"takedown_job_id" uuid,
	"measurement_id" uuid,
	"feet" integer,
	"ownership" text DEFAULT 'rented' NOT NULL,
	"storage" text,
	"details" text,
	"installed_on" date,
	"warranty_until" date,
	"controller" text,
	"notes" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	"deleted_at" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "light_installs" ADD CONSTRAINT "light_installs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "light_installs" ADD CONSTRAINT "light_installs_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "light_installs" ADD CONSTRAINT "light_installs_address_id_addresses_id_fk" FOREIGN KEY ("address_id") REFERENCES "public"."addresses"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "light_installs" ADD CONSTRAINT "light_installs_install_job_id_jobs_id_fk" FOREIGN KEY ("install_job_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "light_installs" ADD CONSTRAINT "light_installs_takedown_job_id_jobs_id_fk" FOREIGN KEY ("takedown_job_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "light_installs" ADD CONSTRAINT "light_installs_measurement_id_light_measurements_id_fk" FOREIGN KEY ("measurement_id") REFERENCES "public"."light_measurements"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "light_installs_org_season_idx" ON "light_installs" USING btree ("organization_id","season");--> statement-breakpoint
CREATE UNIQUE INDEX "light_installs_install_job_uq" ON "light_installs" USING btree ("install_job_id");--> statement-breakpoint
CREATE INDEX "light_installs_customer_idx" ON "light_installs" USING btree ("customer_id");