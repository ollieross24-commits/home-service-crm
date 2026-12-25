CREATE TABLE "email_problems" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"address" text NOT NULL,
	"kind" text NOT NULL,
	"reason" text NOT NULL,
	"at" timestamp with time zone NOT NULL,
	"times" integer DEFAULT 1 NOT NULL,
	"cleared_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_messages" ADD COLUMN "problem" text;--> statement-breakpoint
ALTER TABLE "outbound_messages" ADD COLUMN "problem_note" text;--> statement-breakpoint
ALTER TABLE "email_problems" ADD CONSTRAINT "email_problems_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "email_problems_address_uq" ON "email_problems" USING btree ("organization_id","address");--> statement-breakpoint
CREATE INDEX "outbound_emails_provider_idx" ON "outbound_emails" USING btree ("provider_message_id");--> statement-breakpoint
SELECT app_add_updated_at_trigger('email_problems');--> statement-breakpoint
SELECT app_enable_tenant_rls('email_problems');
