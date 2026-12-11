CREATE TABLE "mcp_links" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid NOT NULL,
	"name" text NOT NULL,
	"token_hash" text NOT NULL,
	"allow_changes" boolean DEFAULT false NOT NULL,
	"last_used_at" timestamp with time zone,
	"revoked_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "mcp_links" ADD CONSTRAINT "mcp_links_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "mcp_links" ADD CONSTRAINT "mcp_links_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "mcp_links_token_hash_uq" ON "mcp_links" USING btree ("token_hash");--> statement-breakpoint
CREATE INDEX "mcp_links_org_idx" ON "mcp_links" USING btree ("organization_id");--> statement-breakpoint
SELECT app_enable_tenant_rls('mcp_links');
--> statement-breakpoint
SELECT app_add_updated_at_trigger('mcp_links');
--> statement-breakpoint
SELECT app_add_audit_trigger('mcp_links');
