ALTER TABLE "machine_revenue" ADD COLUMN "external_ref" text;--> statement-breakpoint
ALTER TABLE "vending_machines" ADD COLUMN "reader_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "machine_revenue_ext_uq" ON "machine_revenue" USING btree ("organization_id","source","external_ref");--> statement-breakpoint
CREATE UNIQUE INDEX "vending_machines_reader_uq" ON "vending_machines" USING btree ("organization_id","reader_id");