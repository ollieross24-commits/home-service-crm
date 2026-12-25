CREATE TABLE "outbound_turns" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"workflow_id" uuid NOT NULL,
	"step_id" text NOT NULL,
	"user_id" uuid NOT NULL,
	"last_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_turns" ADD CONSTRAINT "outbound_turns_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_turns" ADD CONSTRAINT "outbound_turns_workflow_id_outbound_workflows_id_fk" FOREIGN KEY ("workflow_id") REFERENCES "public"."outbound_workflows"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_turns" ADD CONSTRAINT "outbound_turns_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_turns_one_uq" ON "outbound_turns" USING btree ("workflow_id","step_id","user_id");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_turns');
