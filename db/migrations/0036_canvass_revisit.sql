ALTER TABLE "canvass_pins" ADD COLUMN "revisit_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "canvass_pins" ADD COLUMN "revisit_by" uuid;--> statement-breakpoint
ALTER TABLE "canvass_pins" ADD COLUMN "revisit_remind" text DEFAULT 'day_before' NOT NULL;--> statement-breakpoint
ALTER TABLE "canvass_pins" ADD COLUMN "revisit_reminded_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "canvass_pins" ADD CONSTRAINT "canvass_pins_revisit_by_user_id_fk" FOREIGN KEY ("revisit_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "canvass_pins_revisit_idx" ON "canvass_pins" USING btree ("organization_id","revisit_at");