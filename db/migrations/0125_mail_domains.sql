CREATE TABLE "mail_domains" (
	"domain" text PRIMARY KEY NOT NULL,
	"ok" boolean NOT NULL,
	"checked_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
GRANT SELECT ON mail_domains TO crm_app;
