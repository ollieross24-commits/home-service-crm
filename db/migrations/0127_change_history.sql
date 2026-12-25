ALTER TABLE "audit_logs" ADD COLUMN "seq" bigint NOT NULL GENERATED ALWAYS AS IDENTITY (sequence name "audit_logs_seq_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1);
--> statement-breakpoint
-- The history of who changed what: keep only what changed, leave out every secret, skip what isn't a change anybody
-- made, and cover the outbound side, leads, gift certificates and deleted notes and files too.

-- What goes in the history of a row. Anything that opens a door (tokens, keys, hashes, connection details, entry
-- codes) and pictures only leave behind that they changed. A very long text is kept as its size and a fingerprint.
CREATE OR REPLACE FUNCTION app_audit_slim(v jsonb, changed boolean) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN v IS NULL THEN NULL ELSE coalesce(jsonb_object_agg(k, CASE
      WHEN hide THEN '{"hidden": true}'::jsonb
      WHEN length(x::text) > 4000 THEN jsonb_build_object('long', length(x::text), 'print', md5(x::text))
      ELSE x END) FILTER (WHERE changed OR NOT hide), '{}'::jsonb) END
  FROM (
    SELECT k, x, k ~ '(encrypted|hash|token|secret|password|credential|_data$|_ref$|^visitor_key$|^sin_|^meta$|^config$|^access_notes$|^signature_image$)'
      OR (jsonb_typeof(x) IN ('object', 'array') AND x::text ~* '"[^"]*(token|secret|password|api_?key)[^"]*": ') AS hide
    FROM jsonb_each(v) AS e(k, x)
  ) f
$$;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_audit_row() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_org uuid;
  v_id uuid;
  v_before jsonb;
  v_after jsonb;
  v_changed text[];
  v_col text;
  v_old jsonb;
  v_new jsonb;
  -- Counters and "last seen" times. On their own they aren't a change somebody made.
  quiet constant text[] := ARRAY['updated_at','unread_count','last_message_at','last_message_preview','visitor_seen_at','visitor_page','last_used_at','last_at','asked','used','opens','first_opened_at','last_opened_at','opened_at','viewed_at','clicks','checked_at','attempts','last_called_at','last_outcome','waiting_since','score','last_reminder_at','reminders_sent','renewal_reminder_sent_at','referral_code','portal_token','public_token','admin_note','discount_note','billing_coupon_id'];
  -- Says which one it was, also when that part didn't change.
  names constant text[] := ARRAY['name','title','company','company_name','display_name','contact_name','number','email','key','kind','label','user_id','customer_id','prospect_id','invoice_id','amount_cents','currency','filename','entity_type','entity_id','conversation_id'];
BEGIN
  IF TG_OP <> 'INSERT' THEN v_before := to_jsonb(OLD); END IF;
  IF TG_OP <> 'DELETE' THEN v_after := to_jsonb(NEW); END IF;

  IF TG_OP = 'UPDATE' THEN
    SELECT array_agg(k) INTO v_changed FROM jsonb_each(v_after) AS e(k, x) WHERE x IS DISTINCT FROM v_before -> k AND k <> ALL (quiet);
    IF v_changed IS NULL THEN RETURN NEW; END IF;
  END IF;

  -- Whoever knows the code of a gift certificate can spend it.
  IF TG_TABLE_NAME = 'gift_certificates' THEN
    v_before := v_before - 'code';
    v_after := v_after - 'code';
  END IF;

  -- What somebody wrote in a note and took back stays gone: only that it changed is kept.
  IF TG_TABLE_NAME IN ('notes', 'outbound_notes', 'conversation_notes') THEN
    v_before := v_before || '{"body": {"hidden": true}}'::jsonb;
    v_after := v_after || '{"body": {"hidden": true}}'::jsonb;
  END IF;

  v_id := (coalesce(v_after, v_before) ->> 'id')::uuid;
  -- organizations table: the row id is the org id
  v_org := CASE WHEN TG_TABLE_NAME = 'organizations' THEN v_id ELSE (coalesce(v_after, v_before) ->> 'organization_id')::uuid END;

  -- A business being removed: its rows go with it, and so would their audit entries, so don't write any.
  IF TG_OP = 'DELETE' AND v_org IS NOT NULL AND NOT EXISTS (SELECT 1 FROM organizations WHERE id = v_org) THEN
    RETURN OLD;
  END IF;

  IF TG_OP = 'UPDATE' THEN
    SELECT jsonb_object_agg(k, x) INTO v_before FROM jsonb_each(v_before) AS e(k, x) WHERE k = ANY (v_changed || names);
    SELECT jsonb_object_agg(k, x) INTO v_after FROM jsonb_each(v_after) AS e(k, x) WHERE k = ANY (v_changed || names);
    -- One switch in a page of settings is one change: keep the parts that differ, not the whole page.
    FOREACH v_col IN ARRAY v_changed LOOP
      IF jsonb_typeof(v_before -> v_col) = 'object' AND jsonb_typeof(v_after -> v_col) = 'object' THEN
        SELECT coalesce(jsonb_object_agg(k, v_before -> v_col -> k) FILTER (WHERE v_before -> v_col ? k), '{}'::jsonb),
               coalesce(jsonb_object_agg(k, v_after -> v_col -> k) FILTER (WHERE v_after -> v_col ? k), '{}'::jsonb)
          INTO v_old, v_new
          FROM (SELECT jsonb_object_keys((v_before -> v_col) || (v_after -> v_col)) AS k) p
          WHERE v_before -> v_col -> k IS DISTINCT FROM v_after -> v_col -> k;
        v_before := jsonb_set(v_before, ARRAY[v_col], v_old);
        v_after := jsonb_set(v_after, ARRAY[v_col], v_new);
      END IF;
    END LOOP;
  ELSIF TG_OP = 'INSERT' THEN
    v_after := jsonb_strip_nulls(v_after);
  END IF;

  INSERT INTO audit_logs (organization_id, actor_user_id, actor_type, action, entity_type, entity_id, before, after)
  VALUES (
    v_org,
    app_current_user(),
    CASE WHEN app_current_user() IS NULL THEN 'system' ELSE 'user' END,
    lower(TG_OP),
    TG_TABLE_NAME,
    v_id,
    app_audit_slim(v_before, TG_OP = 'UPDATE'),
    app_audit_slim(v_after, TG_OP = 'UPDATE')
  );
  RETURN COALESCE(NEW, OLD);
END $$;
--> statement-breakpoint
SELECT app_add_audit_trigger(t) FROM unnest(ARRAY[
  'leads','lead_stages','lead_sources','gift_certificates','crews','integration_connections','courses',
  'client_accounts','client_plans','client_templates','affiliates','affiliate_programs','affiliate_payouts',
  'outbound_people','outbound_workflows','outbound_pages','outbound_booking_types','outbound_products','outbound_coupons',
  'outbound_proposals','outbound_proposal_templates','outbound_pay_requests','outbound_saved','outbound_fields',
  'outbound_links','outbound_goals','outbound_apps','outbound_sites','outbound_shops','outbound_posts','outbound_stages'
]::regclass[]) t;
--> statement-breakpoint
-- Many of these are made every day, and that shows where they are. Here it matters when one is changed or gone.
DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['files','notes','outbound_notes','conversation_notes'] LOOP
    EXECUTE format('DROP TRIGGER IF EXISTS audit_row ON %I', t);
    EXECUTE format('CREATE TRIGGER audit_row AFTER UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION app_audit_row()', t);
  END LOOP;
END $$;
--> statement-breakpoint
-- Somebody who only sees their own prospects doesn't get to read about everybody's here either.
CREATE POLICY only_mine ON audit_logs AS RESTRICTIVE FOR SELECT TO crm_app USING ((SELECT app_only_mine()) IS NULL OR (entity_type NOT LIKE 'outbound\_%' AND entity_type NOT IN ('conversations', 'conversation_notes', 'client_accounts', 'files', 'notes', 'signatures')));
