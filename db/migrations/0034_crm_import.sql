CREATE TABLE "import_refs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"source" text NOT NULL,
	"kind" text NOT NULL,
	"external_id" text NOT NULL,
	"entity_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "import_refs" ADD CONSTRAINT "import_refs_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "import_refs_uq" ON "import_refs" USING btree ("organization_id","source","kind","external_id");--> statement-breakpoint
CREATE INDEX "import_refs_entity_idx" ON "import_refs" USING btree ("entity_id");--> statement-breakpoint
SELECT app_enable_tenant_rls('import_refs');
