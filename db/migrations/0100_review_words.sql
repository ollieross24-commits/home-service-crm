ALTER TABLE "review_requests" ADD COLUMN "quote" text;--> statement-breakpoint
ALTER TABLE "review_requests" ADD COLUMN "quote_name" text;--> statement-breakpoint
ALTER TABLE "review_requests" ADD COLUMN "quote_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "review_requests" ADD COLUMN "shown_at" timestamp with time zone;--> statement-breakpoint
CREATE INDEX "review_requests_shown_idx" ON "review_requests" USING btree ("organization_id","shown_at") WHERE "review_requests"."shown_at" is not null;