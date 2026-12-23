CREATE TABLE "verbindung" (
	"app" text PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"schluessel" text NOT NULL,
	"link" text,
	"ha_pfad" text,
	"instanz_id" text,
	"gegenseitig" boolean DEFAULT false NOT NULL,
	"schluessel_id" uuid,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "verbindung" ADD CONSTRAINT "verbindung_schluessel_id_api_schluessel_id_fk" FOREIGN KEY ("schluessel_id") REFERENCES "public"."api_schluessel"("id") ON DELETE set null ON UPDATE no action;