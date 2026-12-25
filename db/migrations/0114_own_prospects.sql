-- "Callers only see their own prospects": one switch for the business.
--
-- For somebody the switch applies to, every read sets app.only_mine to their user id (see withTenant). The policies below then
-- hide prospects that aren't theirs, and everything attached to those, whichever page or search asked.
-- Changes are checked on the way in instead (app_not_theirs), because stops, duplicate numbers and booking
-- times have to look at everybody's prospects to be right.

CREATE OR REPLACE FUNCTION app_only_mine() RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT nullif(current_setting('app.only_mine', true), '')::uuid
$$;
--> statement-breakpoint
-- The one rule for whose prospects somebody sees: their own, ones without an owner, and ones they have a meeting,
-- an open deal, a to-do or a conversation with. It runs as the table owner so the policies that use it don't go round in circles,
-- and it never answers for another business than the current one.
CREATE OR REPLACE FUNCTION app_prospects_of(org uuid, person uuid, one uuid DEFAULT NULL) RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT x.id FROM (
    SELECT p.id FROM outbound_prospects p WHERE p.organization_id = org AND (p.owner_id IS NULL OR p.owner_id = person)
    UNION ALL
    SELECT b.prospect_id FROM outbound_bookings b WHERE b.organization_id = org AND b.host_id = person AND b.prospect_id IS NOT NULL AND b.status IN ('booked', 'done', 'no_show')
    UNION ALL
    SELECT m.prospect_id FROM outbound_bookings h JOIN outbound_bookings m ON m.id = h.with_id WHERE h.organization_id = org AND h.host_id = person AND m.prospect_id IS NOT NULL AND m.status IN ('booked', 'done', 'no_show')
    UNION ALL
    SELECT d.prospect_id FROM outbound_deals d WHERE d.organization_id = org AND d.owner_id = person AND d.status = 'open'
    UNION ALL
    SELECT c.prospect_id FROM conversations c WHERE c.organization_id = org AND c.assigned_to = person AND c.prospect_id IS NOT NULL
    UNION ALL
    SELECT t.entity_id FROM tasks t WHERE t.organization_id = org AND t.entity_type = 'outbound_prospect' AND t.assignee_id = person AND t.completed_at IS NULL
  ) x
  WHERE (one IS NULL OR x.id = one) AND (app_current_org() IS NULL OR org = app_current_org())
$$;
--> statement-breakpoint
-- Whether any of these ids is a prospect somebody doesn't see, or something attached to one.
CREATE OR REPLACE FUNCTION app_not_theirs(person uuid, ids uuid[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM (
      SELECT id AS prospect_id, organization_id FROM outbound_prospects WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_activity WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_bookings WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_calls WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_deals WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_messages WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_notes WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_orders WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_people WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_proposals WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_replies WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_site_checks WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_submissions WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_subscriptions WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_workflow_runs WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM conversations WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM course_members WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM client_accounts WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM affiliate_referrals WHERE id = ANY(ids)
      UNION ALL SELECT c.prospect_id, c.organization_id FROM messages m JOIN conversations c ON c.id = m.conversation_id WHERE m.id = ANY(ids)
      UNION ALL SELECT entity_id, organization_id FROM tasks WHERE id = ANY(ids) AND entity_type = 'outbound_prospect'
      UNION ALL SELECT entity_id, organization_id FROM files WHERE id = ANY(ids) AND entity_type = 'prospect'
    ) x
    WHERE x.prospect_id IS NOT NULL AND x.organization_id = app_current_org()
      AND x.prospect_id NOT IN (SELECT app_prospects_of(app_current_org(), person))
  )
$$;
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_prospects AS RESTRICTIVE FOR SELECT TO crm_app USING ((SELECT app_only_mine()) IS NULL OR id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_activity AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_bookings AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_calls AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_deals AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_messages AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_notes AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_orders AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_people AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_proposals AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_replies AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_site_checks AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_submissions AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_subscriptions AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_workflow_runs AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON conversations AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON course_members AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON client_accounts AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON affiliate_referrals AS RESTRICTIVE FOR SELECT TO crm_app USING (prospect_id IS NULL OR (SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON tasks AS RESTRICTIVE FOR SELECT TO crm_app USING (entity_type IS DISTINCT FROM 'outbound_prospect' OR (SELECT app_only_mine()) IS NULL OR entity_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON files AS RESTRICTIVE FOR SELECT TO crm_app USING (entity_type IS DISTINCT FROM 'prospect' OR (SELECT app_only_mine()) IS NULL OR entity_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON messages AS RESTRICTIVE FOR SELECT TO crm_app USING ((SELECT app_only_mine()) IS NULL OR EXISTS (SELECT 1 FROM conversations c WHERE c.id = conversation_id));
