ALTER TABLE "api_schluessel" ADD COLUMN "fuer" text;--> statement-breakpoint
ALTER TABLE "api_schluessel" ADD COLUMN "angelegt_von" uuid;--> statement-breakpoint
-- Der Schlüssel, den Pleje schon hat, war bisher an der Verbindung vermerkt.
UPDATE "api_schluessel" SET "fuer" = 'pleje' WHERE "id" IN (SELECT "schluessel_id" FROM "verbindung" WHERE "app" = 'pleje');--> statement-breakpoint
ALTER TABLE "verbindung" DROP CONSTRAINT "verbindung_schluessel_id_api_schluessel_id_fk";--> statement-breakpoint
ALTER TABLE "api_schluessel" ADD CONSTRAINT "api_schluessel_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "verbindung" DROP COLUMN "schluessel_id";