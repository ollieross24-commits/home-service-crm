DROP INDEX "outbound_images_org_idx";--> statement-breakpoint
ALTER TABLE "outbound_images" ADD COLUMN "name" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_images" ADD COLUMN "alt" text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_images" ADD COLUMN "small" text;--> statement-breakpoint
ALTER TABLE "outbound_images" ADD COLUMN "hash" text;--> statement-breakpoint
CREATE INDEX "outbound_images_hash_idx" ON "outbound_images" USING btree ("organization_id","hash");--> statement-breakpoint
CREATE INDEX "outbound_images_org_idx" ON "outbound_images" USING btree ("organization_id","created_at");