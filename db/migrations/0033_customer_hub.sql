ALTER TABLE "customers" ADD COLUMN "portal_token" text;--> statement-breakpoint
ALTER TABLE "customers" ADD CONSTRAINT "customers_portal_token_unique" UNIQUE("portal_token");