CREATE TABLE "outbound_replies" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"organization_id" uuid NOT NULL,
	"prospect_id" uuid NOT NULL,
	"message_id" uuid,
	"provider_id" text,
	"from_email" text,
	"from_name" text,
	"subject" text,
	"body" text NOT NULL,
	"automatic" boolean DEFAULT false NOT NULL,
	"mine" boolean DEFAULT false NOT NULL,
	"doubtful" boolean DEFAULT false NOT NULL,
	"files" jsonb DEFAULT '[]'::jsonb NOT NULL,
	"header_id" text,
	"user_id" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "outbound_messages" ADD COLUMN "sent_to" text;--> statement-breakpoint
ALTER TABLE "outbound_messages" ADD COLUMN "reply_code" text;--> statement-breakpoint
ALTER TABLE "outbound_replies" ADD CONSTRAINT "outbound_replies_organization_id_organizations_id_fk" FOREIGN KEY ("organization_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_replies" ADD CONSTRAINT "outbound_replies_prospect_id_outbound_prospects_id_fk" FOREIGN KEY ("prospect_id") REFERENCES "public"."outbound_prospects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_replies" ADD CONSTRAINT "outbound_replies_message_id_outbound_messages_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."outbound_messages"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "outbound_replies" ADD CONSTRAINT "outbound_replies_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_replies_provider_uq" ON "outbound_replies" USING btree ("provider_id");--> statement-breakpoint
CREATE INDEX "outbound_replies_prospect_idx" ON "outbound_replies" USING btree ("prospect_id","created_at");--> statement-breakpoint
CREATE INDEX "outbound_replies_message_idx" ON "outbound_replies" USING btree ("message_id");--> statement-breakpoint
CREATE INDEX "outbound_replies_org_idx" ON "outbound_replies" USING btree ("organization_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "outbound_messages_reply_code_uq" ON "outbound_messages" USING btree ("reply_code");--> statement-breakpoint
SELECT app_enable_tenant_rls('outbound_replies');--> statement-breakpoint
SELECT app_add_updated_at_trigger('outbound_replies');
