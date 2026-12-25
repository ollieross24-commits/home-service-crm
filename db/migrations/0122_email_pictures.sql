ALTER TABLE "outbound_messages" ADD COLUMN "pictures" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_images" ADD COLUMN "mail" text;--> statement-breakpoint
ALTER TABLE "outbound_images" ADD COLUMN "mail_width" integer;--> statement-breakpoint
ALTER TABLE "outbound_images" ADD COLUMN "mail_height" integer;