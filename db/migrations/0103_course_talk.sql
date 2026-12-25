CREATE TABLE "course_post_thanks" (
	"post_id" uuid NOT NULL,
	"member_id" uuid NOT NULL,
	"organization_id" uuid NOT NULL,
	CONSTRAINT "course_post_thanks_post_id_member_id_pk" PRIMARY KEY("post_id","member_id")
);
--> statement-breakpoint
CREATE TABLE "course_posts" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"course_id" uuid NOT NULL,
	"parent_id" uuid,
	"member_id" uuid,
	"by_agency" boolean DEFAULT false NOT NULL,
	"user_id" uuid,
	"lesson_id" text,
	"title" text,
	"body" text NOT NULL,
	"pinned" boolean DEFAULT false NOT NULL,
	"shown_at" timestamp with time zone,
	"gone_at" timestamp with time zone,
	"active_at" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "course_members" ADD COLUMN "talk_alerts" boolean;--> statement-breakpoint
ALTER TABLE "course_members" ADD COLUMN "muted_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "courses" ADD COLUMN "talk" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "course_post_thanks" ADD CONSTRAINT "course_post_thanks_post_id_course_posts_id_fk" FOREIGN KEY ("post_id") REFERENCES "public"."course_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_post_thanks" ADD CONSTRAINT "course_post_thanks_member_id_course_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."course_members"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_post_thanks" ADD CONSTRAINT "course_post_thanks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_posts" ADD CONSTRAINT "course_posts_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_posts" ADD CONSTRAINT "course_posts_course_id_courses_id_fk" FOREIGN KEY ("course_id") REFERENCES "public"."courses"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_posts" ADD CONSTRAINT "course_posts_parent_id_course_posts_id_fk" FOREIGN KEY ("parent_id") REFERENCES "public"."course_posts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_posts" ADD CONSTRAINT "course_posts_member_id_course_members_id_fk" FOREIGN KEY ("member_id") REFERENCES "public"."course_members"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "course_posts" ADD CONSTRAINT "course_posts_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "course_post_thanks_member_idx" ON "course_post_thanks" USING btree ("member_id");--> statement-breakpoint
CREATE INDEX "course_post_thanks_org_idx" ON "course_post_thanks" USING btree ("organization_id");--> statement-breakpoint
CREATE INDEX "course_posts_course_idx" ON "course_posts" USING btree ("course_id","active_at");--> statement-breakpoint
CREATE INDEX "course_posts_parent_idx" ON "course_posts" USING btree ("parent_id","created_at");--> statement-breakpoint
CREATE INDEX "course_posts_member_idx" ON "course_posts" USING btree ("member_id");--> statement-breakpoint
CREATE INDEX "course_posts_org_idx" ON "course_posts" USING btree ("organization_id");--> statement-breakpoint
SELECT app_enable_tenant_rls('course_posts');--> statement-breakpoint
SELECT app_enable_tenant_rls('course_post_thanks');--> statement-breakpoint
SELECT app_add_updated_at_trigger('course_posts');
