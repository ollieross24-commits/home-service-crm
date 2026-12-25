CREATE TABLE "outbound_ad_clicks" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"kind" text NOT NULL,
	"click_id" text NOT NULL,
	"clicked_at" timestamp with time zone NOT NULL,
	"page" text,
	"agent" text,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_ad_results" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"ad_click_id" uuid,
	"site" text NOT NULL,
	"goal" text NOT NULL,
	"ref" uuid NOT NULL,
	"value_cents" integer,
	"happened_at" timestamp with time zone NOT NULL,
	"sent_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "outbound_ad_setups" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"goals" jsonb NOT NULL,
	"months" integer DEFAULT 12 NOT NULL,
	"key_version" integer DEFAULT 1 NOT NULL,
	"last_at" timestamp with time zone,
	"dataset" text,
	"secret" text,
	"problem" text,
	"checked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_ad_clicks" ADD CONSTRAINT "outbound_ad_clicks_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_ad_clicks" ADD CONSTRAINT "outbound_ad_clicks_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_ad_results" ADD CONSTRAINT "outbound_ad_results_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_ad_results" ADD CONSTRAINT "outbound_ad_results_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_ad_results" ADD CONSTRAINT "outbound_ad_results_ad_click_id_outbound_ad_clicks_id_fk" FOREIGN KEY ("ad_click_id") REFERENCES "public"."outbound_ad_clicks"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_ad_setups" ADD CONSTRAINT "outbound_ad_setups_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_ad_clicks_prospect_idx" ON "outbound_ad_clicks" USING btree ("prospect_id","clicked_at");--> statement-breakpoint
CREATE INDEX "outbound_ad_clicks_time_idx" ON "outbound_ad_clicks" USING btree ("clicked_at");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_ad_results_uq" ON "outbound_ad_results" USING btree ("organization_id","site","goal","ref");--> statement-breakpoint
CREATE INDEX "outbound_ad_results_time_idx" ON "outbound_ad_results" USING btree ("organization_id","happened_at");--> statement-breakpoint
CREATE INDEX "outbound_ad_results_prospect_idx" ON "outbound_ad_results" USING btree ("prospect_id");--> statement-breakpoint
CREATE INDEX "outbound_ad_results_click_idx" ON "outbound_ad_results" USING btree ("ad_click_id");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_ad_setups_org_uq" ON "outbound_ad_setups" USING btree ("organization_id");
--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_ad_clicks');
--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_ad_results');
--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_ad_setups');
--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_ad_setups');
--> statement-breakpoint
SELECT app_add_audit_trigger('outbound_ad_setups');
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_ad_clicks AS RESTRICTIVE FOR SELECT TO crm_app USING ((SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
CREATE POLICY only_mine ON outbound_ad_results AS RESTRICTIVE FOR SELECT TO crm_app USING ((SELECT app_only_mine()) IS NULL OR prospect_id IN (SELECT app_prospects_of((SELECT app_current_org()), (SELECT app_only_mine()))));
--> statement-breakpoint
-- The same rule as in 0129, now with taps on ads and what came of them in it.
CREATE OR REPLACE FUNCTION app_not_theirs(person uuid, ids uuid[]) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT EXISTS (
    SELECT 1 FROM (
      SELECT id AS prospect_id, organization_id FROM outbound_prospects WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_activity WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_ad_clicks WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_ad_results WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_bookings WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_calls WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_deals WHERE id = ANY(ids)
      UNION ALL SELECT prospect_id, organization_id FROM outbound_file_requests WHERE id = ANY(ids)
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
