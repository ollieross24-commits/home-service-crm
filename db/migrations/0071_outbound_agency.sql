CREATE TABLE "outbound_calls" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"user_id" uuid,
	"outcome" text NOT NULL,
	"note" text,
	"callback_at" timestamp with time zone,
	"local_hour" integer,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_lists" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"name" text NOT NULL,
	"niche" text,
	"script_id" uuid,
	"archived" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_prospects" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"list_id" uuid,
	"company" text NOT NULL,
	"contact_name" text,
	"title" text,
	"phone" text,
	"email" text,
	"website" text,
	"city" text,
	"region" text,
	"timezone" text,
	"niche" text,
	"source" text,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"stage" text DEFAULT 'new' NOT NULL,
	"setup_fee_cents" integer DEFAULT 0 NOT NULL,
	"monthly_cents" integer DEFAULT 0 NOT NULL,
	"lost_reason" text,
	"notes" text,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_called_at" timestamp with time zone,
	"last_outcome" text,
	"next_call_at" timestamp with time zone,
	"dnc" boolean DEFAULT false NOT NULL,
	"owner_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_scripts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text DEFAULT 'opener' NOT NULL,
	"title" text NOT NULL,
	"body" text DEFAULT '' NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_calls" ADD CONSTRAINT "outbound_calls_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_calls" ADD CONSTRAINT "outbound_calls_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_calls" ADD CONSTRAINT "outbound_calls_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_lists" ADD CONSTRAINT "outbound_lists_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD CONSTRAINT "outbound_prospects_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD CONSTRAINT "outbound_prospects_list_id_outbound_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."outbound_lists"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD CONSTRAINT "outbound_prospects_owner_id_user_id_fk" FOREIGN KEY ("owner_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_scripts" ADD CONSTRAINT "outbound_scripts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_calls_org_idx" ON "outbound_calls" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE INDEX "outbound_calls_prospect_idx" ON "outbound_calls" USING btree ("prospect_id","created_at");--> statement-breakpoint
CREATE INDEX "outbound_lists_org_idx" ON "outbound_lists" USING btree ("organization_id","archived");--> statement-breakpoint
CREATE INDEX "outbound_prospects_org_stage_idx" ON "outbound_prospects" USING btree ("organization_id","stage");--> statement-breakpoint
CREATE INDEX "outbound_prospects_next_idx" ON "outbound_prospects" USING btree ("organization_id","next_call_at");--> statement-breakpoint
CREATE INDEX "outbound_prospects_phone_idx" ON "outbound_prospects" USING btree ("organization_id","phone");--> statement-breakpoint
CREATE INDEX "outbound_prospects_list_idx" ON "outbound_prospects" USING btree ("list_id");--> statement-breakpoint
CREATE INDEX "outbound_scripts_org_idx" ON "outbound_scripts" USING btree ("organization_id","kind");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_lists');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_lists');--> statement-breakpoint
SELECT app_add_audit_trigger('outbound_lists');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_prospects');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_prospects');--> statement-breakpoint
SELECT app_add_audit_trigger('outbound_prospects');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_calls');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_calls');--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_scripts');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_scripts');--> statement-breakpoint
SELECT app_add_audit_trigger('outbound_scripts');
