CREATE TABLE "review_requests" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"token" text NOT NULL,
	"customer_id" uuid,
	"job_id" uuid,
	"source" text NOT NULL,
	"name" text,
	"channel" text,
	"sent_at" timestamp with time zone,
	"opened_at" timestamp with time zone,
	"rating" integer,
	"comment" text,
	"contact" text,
	"wants_contact" boolean DEFAULT false NOT NULL,
	"answered_at" timestamp with time zone,
	"google_at" timestamp with time zone,
	"handled_at" timestamp with time zone,
	"handled_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "review_requests_rating_ck" CHECK ("review_requests"."rating" is null or "review_requests"."rating" between 1 and 5)
);
--> statement-breakpoint
ALTER TABLE "review_requests" ADD CONSTRAINT "review_requests_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_requests" ADD CONSTRAINT "review_requests_customer_id_customers_id_fk" FOREIGN KEY ("customer_id") REFERENCES "public"."customers"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_requests" ADD CONSTRAINT "review_requests_job_id_jobs_id_fk" FOREIGN KEY ("job_id") REFERENCES "public"."jobs"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "review_requests" ADD CONSTRAINT "review_requests_handled_by_user_id_fk" FOREIGN KEY ("handled_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "review_requests_token_uq" ON "review_requests" USING btree ("token");--> statement-breakpoint
CREATE UNIQUE INDEX "review_requests_job_uq" ON "review_requests" USING btree ("organization_id","job_id") WHERE "review_requests"."job_id" is not null;--> statement-breakpoint
CREATE INDEX "review_requests_org_idx" ON "review_requests" USING btree ("organization_id","answered_at");--> statement-breakpoint
CREATE INDEX "review_requests_customer_idx" ON "review_requests" USING btree ("customer_id","created_at");--> statement-breakpoint
SELECT app_enable_tenant_rls('review_requests');--> statement-breakpoint
SELECT app_add_updated_at_trigger('review_requests');
