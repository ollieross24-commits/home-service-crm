ALTER TABLE "memberships" ADD COLUMN "bio" text;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "years_experience" integer;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "photo_data" text;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "photo_type" text;--> statement-breakpoint
ALTER TABLE "memberships" ADD COLUMN "photo_url" text;--> statement-breakpoint
-- Profile photos and logos are kept out of the audit log.
CREATE OR REPLACE FUNCTION app_audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_org uuid;
  v_id uuid;
  v_before jsonb;
  v_after jsonb;
BEGIN
  IF TG_OP = 'DELETE' THEN
    v_before := to_jsonb(OLD);
    v_org := (v_before->>'organization_id')::uuid;
    v_id := (v_before->>'id')::uuid;
  ELSIF TG_OP = 'UPDATE' THEN
    v_before := to_jsonb(OLD);
    v_after := to_jsonb(NEW);
    IF v_before - 'updated_at' = v_after - 'updated_at' THEN
      RETURN NEW;
    END IF;
    v_org := (v_after->>'organization_id')::uuid;
    v_id := (v_after->>'id')::uuid;
  ELSE
    v_after := to_jsonb(NEW);
    v_org := (v_after->>'organization_id')::uuid;
    v_id := (v_after->>'id')::uuid;
  END IF;

  -- organizations table: the row id is the org id
  IF TG_TABLE_NAME = 'organizations' THEN
    v_org := v_id;
  END IF;

  -- A business being removed: its rows go with it, and so would their audit entries, so don't write any.
  IF TG_OP = 'DELETE' AND v_org IS NOT NULL AND NOT EXISTS (SELECT 1 FROM organizations WHERE id = v_org) THEN
    RETURN OLD;
  END IF;

  -- strip secrets (and large images) from audit payloads
  v_before := v_before - 'credentials_encrypted' - 'token_hash' - 'sin_encrypted' - 'photo_data' - 'logo_data';
  v_after := v_after - 'credentials_encrypted' - 'token_hash' - 'sin_encrypted' - 'photo_data' - 'logo_data';

  INSERT INTO audit_logs (organization_id, actor_user_id, actor_type, action, entity_type, entity_id, before, after)
  VALUES (
    v_org,
    app_current_user(),
    CASE WHEN app_current_user() IS NULL THEN 'system' ELSE 'user' END,
    lower(TG_OP),
    TG_TABLE_NAME,
    v_id,
    v_before,
    v_after
  );
  RETURN COALESCE(NEW, OLD);
END $$;
