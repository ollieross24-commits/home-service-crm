CREATE TABLE "knock_sessions" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"started_at" timestamp with time zone DEFAULT now() NOT NULL,
	"ended_at" timestamp with time zone,
	"planned_minutes" integer,
	"territory_id" uuid,
	"path" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "territories" ADD COLUMN "last_worked_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "knock_sessions" ADD CONSTRAINT "knock_sessions_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knock_sessions" ADD CONSTRAINT "knock_sessions_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "knock_sessions" ADD CONSTRAINT "knock_sessions_territory_id_territories_id_fk" FOREIGN KEY ("territory_id") REFERENCES "public"."territories"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "knock_sessions_org_user_idx" ON "knock_sessions" USING btree ("organization_id","user_id","started_at");--> statement-breakpoint
SELECT app_enable_tenant_rls('knock_sessions');
