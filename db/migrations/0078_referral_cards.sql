CREATE TABLE "referral_cards" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"owner_customer_id" uuid NOT NULL,
	"slot" integer NOT NULL,
	"code" text NOT NULL,
	"token" text NOT NULL,
	"amount_cents" bigint NOT NULL,
	"currency" text DEFAULT 'CAD' NOT NULL,
	"status" text DEFAULT 'active' NOT NULL,
	"given_to" text DEFAULT '' NOT NULL,
	"printed_at" timestamp with time zone,
	"used_by_customer_id" uuid,
	"used_as" text,
	"used_invoice_id" uuid,
	"used_payment_id" uuid,
	"used_amount_cents" bigint,
	"used_at" timestamp with time zone,
	"voided_at" timestamp with time zone,
	"void_reason" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "referral_cards" ADD CONSTRAINT "referral_cards_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_cards" ADD CONSTRAINT "referral_cards_owner_customer_id_customers_id_fk" FOREIGN KEY ("owner_customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_cards" ADD CONSTRAINT "referral_cards_used_by_customer_id_customers_id_fk" FOREIGN KEY ("used_by_customer_id") REFERENCES "public"."customers"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_cards" ADD CONSTRAINT "referral_cards_used_invoice_id_invoices_id_fk" FOREIGN KEY ("used_invoice_id") REFERENCES "public"."invoices"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "referral_cards" ADD CONSTRAINT "referral_cards_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "referral_cards_code_uq" ON "referral_cards" USING btree ("code");--> statement-breakpoint
CREATE UNIQUE INDEX "referral_cards_token_uq" ON "referral_cards" USING btree ("token");--> statement-breakpoint
CREATE UNIQUE INDEX "referral_cards_owner_slot_uq" ON "referral_cards" USING btree ("owner_customer_id","slot");--> statement-breakpoint
CREATE UNIQUE INDEX "referral_cards_used_once_uq" ON "referral_cards" USING btree ("organization_id","used_by_customer_id","used_as") WHERE "referral_cards"."status" = 'used';--> statement-breakpoint
CREATE INDEX "referral_cards_org_idx" ON "referral_cards" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "referral_cards_used_by_idx" ON "referral_cards" USING btree ("used_by_customer_id");--> statement-breakpoint
CREATE INDEX "referral_cards_invoice_idx" ON "referral_cards" USING btree ("used_invoice_id");--> statement-breakpoint
SELECT app_enable_tenant_rls('referral_cards');--> statement-breakpoint
SELECT app_add_updated_at_trigger('referral_cards');
