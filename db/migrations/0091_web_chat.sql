ALTER TABLE "conversations" ADD COLUMN "visitor_key" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "visitor_email" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "visitor_phone" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "visitor_text_ok" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "visitor_page" text;--> statement-breakpoint
ALTER TABLE "conversations" ADD COLUMN "visitor_seen_at" timestamp with time zone;--> statement-breakpoint
CREATE UNIQUE INDEX "conversations_visitor_key_uq" ON "conversations" USING btree ("visitor_key");