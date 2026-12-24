CREATE TABLE "outbound_people" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"name" text NOT NULL,
	"title" text,
	"phone" text,
	"email" text,
	"dnc" boolean DEFAULT false NOT NULL,
	"dnd_email" boolean DEFAULT false NOT NULL,
	"dnd_sms" boolean DEFAULT false NOT NULL,
	"consent_basis" text,
	"consent_note" text,
	"consent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_people" ADD CONSTRAINT "outbound_people_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_people" ADD CONSTRAINT "outbound_people_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_people_prospect_idx" ON "outbound_people" USING btree ("prospect_id","created_at");--> statement-breakpoint
CREATE INDEX "outbound_people_phone_idx" ON "outbound_people" USING btree ("organization_id","phone");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_people');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_people');
--> statement-breakpoint
-- "Stop these emails" goes by address, so it still works after a merge or once somebody else is the main contact.
CREATE INDEX "outbound_prospects_mail_key_idx" ON "outbound_prospects" (md5(organization_id::text || ':' || lower(email)));--> statement-breakpoint
CREATE INDEX "outbound_people_mail_key_idx" ON "outbound_people" (md5(organization_id::text || ':' || lower(email)));
