ALTER TABLE "onboarding_completions" ADD COLUMN "signature_image" text;--> statement-breakpoint
ALTER TABLE "onboarding_items" ADD COLUMN "file_key" text;--> statement-breakpoint
ALTER TABLE "onboarding_items" ADD COLUMN "file_name" text;--> statement-breakpoint
ALTER TABLE "onboarding_items" ADD COLUMN "file_hash" text;