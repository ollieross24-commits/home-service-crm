ALTER TABLE "service_plans" ADD COLUMN "discount_type" text DEFAULT 'percent' NOT NULL;--> statement-breakpoint
ALTER TABLE "service_plans" ADD COLUMN "discount_amount_cents" bigint DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "service_plans" ADD COLUMN "visit_prices" jsonb DEFAULT '{}'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "service_plans" ADD COLUMN "agreement_options" jsonb DEFAULT '{}'::jsonb NOT NULL;