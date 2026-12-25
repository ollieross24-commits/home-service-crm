CREATE TABLE "conversation_notes" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"conversation_id" uuid NOT NULL,
	"user_id" uuid,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "conversation_notes" ADD CONSTRAINT "conversation_notes_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_notes" ADD CONSTRAINT "conversation_notes_conversation_id_conversations_id_fk" FOREIGN KEY ("conversation_id") REFERENCES "public"."conversations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "conversation_notes" ADD CONSTRAINT "conversation_notes_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "conversation_notes_conversation_idx" ON "conversation_notes" USING btree ("conversation_id","created_at");
--> statement-breakpoint
SELECT app_enable_tenant_rls('conversation_notes');
--> statement-breakpoint
CREATE POLICY only_mine ON conversation_notes AS RESTRICTIVE FOR SELECT TO crm_app USING ((SELECT app_only_mine()) IS NULL OR EXISTS (SELECT 1 FROM conversations c WHERE c.id = conversation_id));
--> statement-breakpoint
-- The same rule as in 0119, now with notes in conversations in it.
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
      UNION ALL SELECT prospect_id, organization_id FROM outbound_pay_requests WHERE id = ANY(ids)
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
      UNION ALL SELECT c.prospect_id, c.organization_id FROM conversation_notes n JOIN conversations c ON c.id = n.conversation_id WHERE n.id = ANY(ids)
      UNION ALL SELECT entity_id, organization_id FROM tasks WHERE id = ANY(ids) AND entity_type = 'outbound_prospect'
      UNION ALL SELECT entity_id, organization_id FROM files WHERE id = ANY(ids) AND entity_type = 'prospect'
    ) x
    WHERE x.prospect_id IS NOT NULL AND x.organization_id = app_current_org()
      AND x.prospect_id NOT IN (SELECT app_prospects_of(app_current_org(), person))
  )
$$;
