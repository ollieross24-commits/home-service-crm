ALTER TABLE "outbound_links" ADD COLUMN "file_id" uuid;--> statement-breakpoint
ALTER TABLE "outbound_messages" ADD COLUMN "files" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "outbound_links" ADD CONSTRAINT "outbound_links_file_id_files_id_fk" FOREIGN KEY ("file_id") REFERENCES "public"."files"("id") ON DELETE set null ON UPDATE no action;