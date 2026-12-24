CREATE TABLE "outbound_report_mail" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"every" text NOT NULL,
	"next_at" timestamp with time zone NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_report_mail" ADD CONSTRAINT "outbound_report_mail_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_report_mail" ADD CONSTRAINT "outbound_report_mail_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_report_mail_uq" ON "outbound_report_mail" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "outbound_report_mail_due_idx" ON "outbound_report_mail" USING btree ("next_at");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_report_mail');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_report_mail');