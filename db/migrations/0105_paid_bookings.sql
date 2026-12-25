ALTER TABLE "outbound_booking_types" ADD COLUMN "price_cents" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_booking_types" ADD COLUMN "taxable" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_booking_types" ADD COLUMN "terms" text;--> statement-breakpoint
ALTER TABLE "outbound_bookings" ADD COLUMN "held_until" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outbound_orders" ADD COLUMN "booking_id" uuid;--> statement-breakpoint
ALTER TABLE "outbound_orders" ADD CONSTRAINT "outbound_orders_booking_id_outbound_bookings_id_fk" FOREIGN KEY ("booking_id") REFERENCES "public"."outbound_bookings"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_orders_booking_idx" ON "outbound_orders" USING btree ("booking_id");--> statement-breakpoint
-- A time somebody is paying for can't be given to anybody else either.
ALTER TABLE "outbound_bookings" DROP CONSTRAINT "outbound_bookings_no_overlap";--> statement-breakpoint
ALTER TABLE "outbound_bookings" ADD CONSTRAINT "outbound_bookings_no_overlap" EXCLUDE USING gist (host_id WITH =, tstzrange(starts_at, ends_at) WITH &&, slot WITH <>) WHERE (status IN ('booked', 'blocked', 'held'));--> statement-breakpoint
ALTER TABLE "outbound_booking_types" ADD CONSTRAINT "outbound_booking_types_price_ck" CHECK (price_cents >= 0);
