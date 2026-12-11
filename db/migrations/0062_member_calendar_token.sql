ALTER TABLE "memberships" ADD COLUMN "calendar_token" text;--> statement-breakpoint
CREATE UNIQUE INDEX "memberships_calendar_token_uq" ON "memberships" USING btree ("calendar_token");