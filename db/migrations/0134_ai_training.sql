CREATE TABLE "ai_chats" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"items" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"key" text,
	"question" text,
	"body" text NOT NULL,
	"source" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "ai_profiles" (
	"organization_id" uuid PRIMARY KEY NOT NULL,
	"website" text,
	"site_read_at" timestamp with time zone,
	"site_pages" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"skipped" text[] DEFAULT '{}' NOT NULL,
	"follow_ups" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"outlook" jsonb,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "ai_chats" ADD CONSTRAINT "ai_chats_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_chats" ADD CONSTRAINT "ai_chats_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_notes" ADD CONSTRAINT "ai_notes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_notes" ADD CONSTRAINT "ai_notes_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "ai_profiles" ADD CONSTRAINT "ai_profiles_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "ai_chats_org_user_uq" ON "ai_chats" USING btree ("organization_id","user_id");--> statement-breakpoint
CREATE INDEX "ai_notes_org_idx" ON "ai_notes" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "ai_notes_answer_uq" ON "ai_notes" USING btree ("organization_id","key") WHERE "ai_notes"."kind" = 'answer';
--> statement-breakpoint
SELECT app_enable_tenant_rls('ai_profiles');
--> statement-breakpoint
SELECT app_add_updated_at_trigger('ai_profiles');
--> statement-breakpoint
SELECT app_enable_tenant_rls('ai_notes');
--> statement-breakpoint
SELECT app_add_updated_at_trigger('ai_notes');
--> statement-breakpoint
SELECT app_add_audit_trigger('ai_notes');
--> statement-breakpoint
SELECT app_enable_tenant_rls('ai_chats');
--> statement-breakpoint
SELECT app_add_updated_at_trigger('ai_chats');
