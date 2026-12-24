CREATE TABLE "outbound_goals" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"dials" integer DEFAULT 0 NOT NULL,
	"meetings" integer DEFAULT 0 NOT NULL,
	"monthly_cents" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD COLUMN "waiting_since" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outbound_goals" ADD CONSTRAINT "outbound_goals_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_goals" ADD CONSTRAINT "outbound_goals_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_goals_user_idx" ON "outbound_goals" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "outbound_prospects_waiting_idx" ON "outbound_prospects" USING btree ("organization_id","waiting_since") WHERE "outbound_prospects"."waiting_since" is not null;--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_goals');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_goals');
