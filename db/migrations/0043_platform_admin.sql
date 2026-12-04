CREATE TABLE "platform_audit" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"actor_user_id" uuid,
	"action" text NOT NULL,
	"target_type" text NOT NULL,
	"target_id" text,
	"target_name" text,
	"detail" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "platform_staff" (
	"user_id" uuid PRIMARY KEY NOT NULL,
	"role" text NOT NULL,
	"added_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "banned_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "user" ADD COLUMN "ban_reason" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "suspended_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "suspended_reason" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "discount_percent" integer;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "discount_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "discount_note" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "billing_coupon_id" text;--> statement-breakpoint
ALTER TABLE "organizations" ADD COLUMN "admin_note" text;--> statement-breakpoint
ALTER TABLE "platform_audit" ADD CONSTRAINT "platform_audit_actor_user_id_user_id_fk" FOREIGN KEY ("actor_user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_staff" ADD CONSTRAINT "platform_staff_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "platform_staff" ADD CONSTRAINT "platform_staff_added_by_user_id_fk" FOREIGN KEY ("added_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "platform_audit_created_idx" ON "platform_audit" USING btree ("created_at");--> statement-breakpoint
-- Staff tables are for the server only.
REVOKE ALL ON platform_staff, platform_audit FROM crm_app;
--> statement-breakpoint
ALTER TABLE platform_staff ADD CONSTRAINT platform_staff_role_chk CHECK (role IN ('owner', 'admin', 'support', 'viewer'));
--> statement-breakpoint
-- Demo businesses are free but aren't the platform owner's: they become "comped".
UPDATE organizations SET billing_status = 'comped' WHERE settings->>'demo' = 'true';
--> statement-breakpoint
-- The platform owner: owners of the free ("exempt") businesses, which until now was how the app recognised them.
INSERT INTO platform_staff (user_id, role)
SELECT DISTINCT m.user_id, 'owner'
FROM memberships m
JOIN roles r ON r.id = m.role_id AND r.key = 'owner'
JOIN organizations o ON o.id = m.organization_id
WHERE o.billing_status = 'exempt' AND m.status = 'active'
ON CONFLICT DO NOTHING;
