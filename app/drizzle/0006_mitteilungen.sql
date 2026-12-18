CREATE TABLE "haushalt" (
	"id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
	"kalender_token" text,
	CONSTRAINT "haushalt_eine_zeile" CHECK ("id" = 1)
);
--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "melden_zuschieben" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "melden_morgens" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "morgens_um" text DEFAULT '07:00' NOT NULL;--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "morgens_gesendet_fuer" date;--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "zahl_am_symbol" boolean DEFAULT false NOT NULL;