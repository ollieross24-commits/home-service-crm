CREATE TABLE "gift_certificate_uses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"certificate_id" uuid NOT NULL,
	"amount_cents" bigint NOT NULL,
	"invoice_id" uuid,
	"note" text DEFAULT '' NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "gift_certificates" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"code" text NOT NULL,
	"status" text DEFAULT 'draft' NOT NULL,
	"value_cents" bigint,
	"used_cents" bigint DEFAULT 0 NOT NULL,
	"currency" text DEFAULT 'CAD' NOT NULL,
	"to_name" text DEFAULT '' NOT NULL,
	"from_name" text DEFAULT '' NOT NULL,
	"show_names" boolean DEFAULT false NOT NULL,
	"message" text DEFAULT '' NOT NULL,
	"notes" text DEFAULT '' NOT NULL,
	"issued_on" date,
	"last_used_at" timestamp with time zone,
	"source" text DEFAULT 'manual' NOT NULL,
	"purchaser_name" text,
	"purchaser_email" text,
	"recipient_email" text,
	"delivery" text DEFAULT 'digital' NOT NULL,
	"ship_to" jsonb,
	"shipping_cents" bigint DEFAULT 0 NOT NULL,
	"shipped_at" timestamp with time zone,
	"token" text NOT NULL,
	"checkout_ref" text,
	"payment_ref" text,
	"provider_account" text,
	"paid_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "gift_certificate_uses" ADD CONSTRAINT "gift_certificate_uses_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_certificate_uses" ADD CONSTRAINT "gift_certificate_uses_certificate_id_gift_certificates_id_fk" FOREIGN KEY ("certificate_id") REFERENCES "public"."gift_certificates"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_certificate_uses" ADD CONSTRAINT "gift_certificate_uses_invoice_id_invoices_id_fk" FOREIGN KEY ("invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_certificate_uses" ADD CONSTRAINT "gift_certificate_uses_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_certificates" ADD CONSTRAINT "gift_certificates_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gift_certificates" ADD CONSTRAINT "gift_certificates_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gift_certificate_uses_cert_idx" ON "gift_certificate_uses" USING btree ("certificate_id");--> statement-breakpoint
CREATE UNIQUE INDEX "gift_certificates_code_uq" ON "gift_certificates" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "gift_certificates_token_uq" ON "gift_certificates" USING btree ("token");--> statement-breakpoint
CREATE INDEX "gift_certificates_org_idx" ON "gift_certificates" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "gift_certificates_checkout_idx" ON "gift_certificates" USING btree ("checkout_ref");--> statement-breakpoint
SELECT app_enable_tenant_rls('gift_certificates');--> statement-breakpoint
SELECT app_enable_tenant_rls('gift_certificate_uses');--> statement-breakpoint
SELECT app_add_updated_at_trigger('gift_certificates');--> statement-breakpoint
SELECT app_add_updated_at_trigger('gift_certificate_uses');
