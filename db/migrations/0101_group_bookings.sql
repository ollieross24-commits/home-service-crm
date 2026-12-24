ALTER TABLE "outbound_booking_types" ADD COLUMN "seats" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_bookings" ADD COLUMN "slot" text DEFAULT gen_random_uuid()::text NOT NULL;--> statement-breakpoint
CREATE INDEX "outbound_bookings_slot_idx" ON "outbound_bookings" USING btree ("slot");--> statement-breakpoint
-- Places in the same group meeting share a slot and may overlap. Anything else for the same host still can't.
ALTER TABLE "outbound_bookings" DROP CONSTRAINT "outbound_bookings_no_overlap";--> statement-breakpoint
ALTER TABLE "outbound_bookings" ADD CONSTRAINT "outbound_bookings_no_overlap" EXCLUDE USING gist (host_id WITH =, tstzrange(starts_at, ends_at) WITH &&, slot WITH <>) WHERE (status IN ('booked', 'blocked'));--> statement-breakpoint
ALTER TABLE "outbound_booking_types" ADD CONSTRAINT "outbound_booking_types_seats_ck" CHECK (seats BETWEEN 1 AND 100);
