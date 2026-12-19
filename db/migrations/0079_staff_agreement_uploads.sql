ALTER TABLE "staff_agreements" ADD COLUMN "source" text DEFAULT 'template' NOT NULL;--> statement-breakpoint
ALTER TABLE "staff_agreements" ADD COLUMN "file_key" text;--> statement-breakpoint
ALTER TABLE "staff_agreements" ADD COLUMN "file_name" text;