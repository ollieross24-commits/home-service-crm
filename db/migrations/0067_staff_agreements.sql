CREATE TABLE "staff_agreements" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"template_id" uuid,
	"template_version" integer,
	"title" text NOT NULL,
	"rendered_body" text NOT NULL,
	"body_hash" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"public_token" text NOT NULL,
	"fields" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"is_minor" boolean DEFAULT false NOT NULL,
	"guardian_name" text,
	"guardian_email" text,
	"signature_id" uuid,
	"guardian_signature_id" uuid,
	"signed_via" text,
	"sent_at" timestamp with time zone,
	"signed_at" timestamp with time zone,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "staff_agreements" ADD CONSTRAINT "staff_agreements_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_agreements" ADD CONSTRAINT "staff_agreements_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_agreements" ADD CONSTRAINT "staff_agreements_template_id_agreement_templates_id_fk" FOREIGN KEY ("template_id") REFERENCES "public"."agreement_templates"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_agreements" ADD CONSTRAINT "staff_agreements_signature_id_signatures_id_fk" FOREIGN KEY ("signature_id") REFERENCES "public"."signatures"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_agreements" ADD CONSTRAINT "staff_agreements_guardian_signature_id_signatures_id_fk" FOREIGN KEY ("guardian_signature_id") REFERENCES "public"."signatures"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "staff_agreements" ADD CONSTRAINT "staff_agreements_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "staff_agreements_token_uq" ON "staff_agreements" USING btree ("public_token");--> statement-breakpoint
CREATE INDEX "staff_agreements_user_idx" ON "staff_agreements" USING btree ("organization_id","user_id");--> statement-breakpoint
SELECT app_enable_tenant_rls('staff_agreements');--> statement-breakpoint
SELECT app_add_updated_at_trigger('staff_agreements');--> statement-breakpoint
SELECT app_add_audit_trigger('staff_agreements');--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_staff_agreement_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.status = 'signed' AND (NEW.rendered_body <> OLD.rendered_body OR NEW.body_hash <> OLD.body_hash) THEN
    RAISE EXCEPTION 'Signed agreements cannot be changed' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END $$;--> statement-breakpoint
CREATE TRIGGER staff_agreements_immutable BEFORE UPDATE ON staff_agreements FOR EACH ROW EXECUTE FUNCTION app_staff_agreement_immutable();
