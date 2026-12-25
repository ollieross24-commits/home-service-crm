CREATE TABLE "outbound_proposal_templates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"title" text NOT NULL,
	"body" jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_proposals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"number" integer NOT NULL,
	"prospect_id" uuid,
	"deal_id" uuid,
	"company" text NOT NULL,
	"title" text NOT NULL,
	"body" jsonb NOT NULL,
	"valid_until" date,
	"status" text DEFAULT 'draft' NOT NULL,
	"sent_at" timestamp with time zone,
	"first_opened_at" timestamp with time zone,
	"last_opened_at" timestamp with time zone,
	"opens" integer DEFAULT 0 NOT NULL,
	"closed_at" timestamp with time zone,
	"decline_reason" text,
	"signed" jsonb,
	"signature_id" uuid,
	"invoice_id" uuid,
	"owner_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_proposal_templates" ADD CONSTRAINT "outbound_proposal_templates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_proposals" ADD CONSTRAINT "outbound_proposals_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_proposals" ADD CONSTRAINT "outbound_proposals_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_proposals" ADD CONSTRAINT "outbound_proposals_deal_id_outbound_deals_id_fk" FOREIGN KEY ("deal_id") REFERENCES "public"."outbound_deals"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_proposals" ADD CONSTRAINT "outbound_proposals_signature_id_signatures_id_fk" FOREIGN KEY ("signature_id") REFERENCES "public"."signatures"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_proposals" ADD CONSTRAINT "outbound_proposals_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_proposals" ADD CONSTRAINT "outbound_proposals_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_proposal_templates_org_idx" ON "outbound_proposal_templates" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_proposals_number_uq" ON "outbound_proposals" USING btree ("organization_id","number");--> statement-breakpoint
CREATE INDEX "outbound_proposals_org_idx" ON "outbound_proposals" USING btree ("organization_id","status","created_at");--> statement-breakpoint
CREATE INDEX "outbound_proposals_prospect_idx" ON "outbound_proposals" USING btree ("prospect_id");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_proposals');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_proposal_templates');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_proposals');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_proposal_templates');