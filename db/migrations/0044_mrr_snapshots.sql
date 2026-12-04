CREATE TABLE "platform_mrr_snapshots" (
	"day" date PRIMARY KEY NOT NULL,
	"mrr_cents" integer NOT NULL,
	"paying" integer NOT NULL,
	"trialing" integer NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
REVOKE ALL ON platform_mrr_snapshots FROM crm_app;
