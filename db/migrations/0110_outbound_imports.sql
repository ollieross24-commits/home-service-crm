CREATE TABLE "outbound_imports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"user_id" uuid,
	"name" text NOT NULL,
	"columns" jsonb NOT NULL,
	"list_id" uuid,
	"tags" text[] DEFAULT '{}' NOT NULL,
	"fill" boolean DEFAULT false NOT NULL,
	"together" boolean DEFAULT false NOT NULL,
	"counts" jsonb DEFAULT '{}'::jsonb NOT NULL,
	"rows_at" timestamp with time zone DEFAULT now() NOT NULL,
	"undone_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD COLUMN "import_id" uuid;--> statement-breakpoint
ALTER TABLE "outbound_imports" ADD CONSTRAINT "outbound_imports_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_imports" ADD CONSTRAINT "outbound_imports_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_imports" ADD CONSTRAINT "outbound_imports_list_id_outbound_lists_id_fk" FOREIGN KEY ("list_id") REFERENCES "public"."outbound_lists"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_imports_org_idx" ON "outbound_imports" USING btree ("organization_id","created_at");--> statement-breakpoint
ALTER TABLE "outbound_prospects" ADD CONSTRAINT "outbound_prospects_import_id_outbound_imports_id_fk" FOREIGN KEY ("import_id") REFERENCES "public"."outbound_imports"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "outbound_prospects_import_idx" ON "outbound_prospects" USING btree ("import_id");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_imports');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_imports');
