ALTER TABLE "outbound_booking_types" ADD COLUMN "together" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_bookings" ADD COLUMN "with_id" uuid;--> statement-breakpoint
ALTER TABLE "outbound_bookings" ADD CONSTRAINT "outbound_bookings_with_id_outbound_bookings_id_fk" FOREIGN KEY ("with_id") REFERENCES "public"."outbound_bookings"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_bookings_with_idx" ON "outbound_bookings" USING btree ("with_id");--> statement-breakpoint
ALTER TABLE "outbound_booking_types" ADD CONSTRAINT "outbound_booking_types_together_ck" CHECK (NOT together OR seats = 1);--> statement-breakpoint
-- Everybody else's time follows the meeting they're in: moved, let go, held or taken together with it.
-- When one of them is busy by then, the overlap rule refuses the whole change.
CREATE FUNCTION outbound_booking_others() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE outbound_bookings SET
    status = CASE WHEN NEW.status IN ('canceled', 'lapsed') THEN 'lapsed' WHEN NEW.status = 'held' THEN 'held' ELSE 'blocked' END,
    starts_at = NEW.starts_at, ends_at = NEW.ends_at, held_until = NEW.held_until
  WHERE with_id = NEW.id AND organization_id = NEW.organization_id;
  RETURN NULL;
END $$;--> statement-breakpoint
CREATE TRIGGER outbound_booking_others AFTER UPDATE OF status, starts_at, ends_at, held_until ON "outbound_bookings"
  FOR EACH ROW WHEN (NEW.with_id IS NULL AND (OLD.status, OLD.starts_at, OLD.ends_at, OLD.held_until) IS DISTINCT FROM (NEW.status, NEW.starts_at, NEW.ends_at, NEW.held_until))
  EXECUTE FUNCTION outbound_booking_others();
