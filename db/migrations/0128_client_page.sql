ALTER TABLE "files" ADD COLUMN "shared_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD COLUMN "portal_key" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD COLUMN "portal_off" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD COLUMN "unchecked" text[] DEFAULT '{}' NOT NULL;--> statement-breakpoint
-- A visitor can type a known phone number with an address of their own, and fill the gap on somebody else's record.
-- Until somebody on the team changes it or says it's right, it's marked, and no link to their client page goes there.
-- A statement that sets the marks itself is left alone.
CREATE FUNCTION app_mark_unchecked() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  IF NEW.unchecked IS DISTINCT FROM OLD.unchecked THEN RETURN NEW; END IF;
  IF NEW.email IS DISTINCT FROM OLD.email THEN
    NEW.unchecked := array_remove(NEW.unchecked, 'email');
    IF NEW.email IS NOT NULL AND app_current_user() IS NULL THEN NEW.unchecked := NEW.unchecked || 'email'::text; END IF;
  END IF;
  IF NEW.phone IS DISTINCT FROM OLD.phone THEN
    NEW.unchecked := array_remove(NEW.unchecked, 'phone');
    IF NEW.phone IS NOT NULL AND app_current_user() IS NULL THEN NEW.unchecked := NEW.unchecked || 'phone'::text; END IF;
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER mark_unchecked BEFORE UPDATE OF email, phone ON outbound_prospects FOR EACH ROW EXECUTE FUNCTION app_mark_unchecked();
