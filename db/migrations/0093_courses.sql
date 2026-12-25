CREATE TABLE "course_members" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"name" text NOT NULL,
	"email" text,
	"prospect_id" uuid,
	"user_id" uuid,
	"client_org_id" uuid,
	"source" text NOT NULL,
	"key_version" integer DEFAULT 1 NOT NULL,
	"joined_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone,
	"completed_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "course_progress" (
	"member_id" uuid NOT NULL,
	"lesson_id" text NOT NULL,
	"organization_id" uuid NOT NULL,
	"done_at" timestamp with time zone,
	"score" integer,
	"tries" integer DEFAULT 0 NOT NULL,
	CONSTRAINT "course_progress_member_id_lesson_id_pk" PRIMARY KEY("member_id","lesson_id")
);
--> statement-breakpoint
CREATE TABLE "courses" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"title" text NOT NULL,
	"summary" text,
	"slug" text NOT NULL,
	"key" text NOT NULL,
	"cover_id" uuid,
	"sections" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"live" boolean DEFAULT false NOT NULL,
	"open" boolean DEFAULT false NOT NULL,
	"for_clients" boolean DEFAULT false NOT NULL,
	"in_order" boolean DEFAULT false NOT NULL,
	"pass_percent" integer DEFAULT 80 NOT NULL,
	"certificate" boolean DEFAULT false NOT NULL,
	"tag" text,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "course_members" ADD CONSTRAINT "course_members_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_members" ADD CONSTRAINT "course_members_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_members" ADD CONSTRAINT "course_members_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_members" ADD CONSTRAINT "course_members_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_members" ADD CONSTRAINT "course_members_client_org_id_organizations_id_fk" FOREIGN KEY ("client_org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_progress" ADD CONSTRAINT "course_progress_member_id_course_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."course_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_progress" ADD CONSTRAINT "course_progress_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_cover_id_outbound_images_id_fk" FOREIGN KEY ("cover_id") REFERENCES "public"."outbound_images"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "courses" ADD CONSTRAINT "courses_created_by_user_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "course_members_email_uq" ON "course_members" USING btree ("course_id","email") WHERE "course_members"."user_id" is null and "course_members"."email" is not null;--> statement-breakpoint
CREATE UNIQUE INDEX "course_members_user_uq" ON "course_members" USING btree ("course_id","user_id","client_org_id") WHERE "course_members"."user_id" is not null;--> statement-breakpoint
CREATE INDEX "course_members_org_idx" ON "course_members" USING btree ("organization_id","course_id");--> statement-breakpoint
CREATE INDEX "course_members_prospect_idx" ON "course_members" USING btree ("prospect_id");--> statement-breakpoint
CREATE INDEX "course_progress_org_idx" ON "course_progress" USING btree ("organization_id");--> statement-breakpoint
CREATE UNIQUE INDEX "courses_slug_uq" ON "courses" USING btree ("slug");--> statement-breakpoint
CREATE UNIQUE INDEX "courses_key_uq" ON "courses" USING btree ("organization_id","key");--> statement-breakpoint
SELECT app_enable_tenant_rls('courses');--> statement-breakpoint
SELECT app_enable_tenant_rls('course_members');--> statement-breakpoint
SELECT app_enable_tenant_rls('course_progress');--> statement-breakpoint
SELECT app_add_updated_at_trigger('courses');--> statement-breakpoint
SELECT app_add_updated_at_trigger('course_members');
