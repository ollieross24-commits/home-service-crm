ALTER TABLE "tasks" ADD COLUMN "repeat" jsonb;--> statement-breakpoint
ALTER TABLE "outbound_bookings" ADD COLUMN "series_id" uuid;--> statement-breakpoint
ALTER TABLE "outbound_bookings" ADD COLUMN "repeats" text;--> statement-breakpoint
CREATE INDEX "outbound_bookings_series_idx" ON "outbound_bookings" USING btree ("series_id");