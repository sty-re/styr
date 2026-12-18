CREATE TABLE "vorrat_charge" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vorrat_id" uuid NOT NULL,
	"menge" double precision NOT NULL,
	"haltbar_bis" timestamp with time zone,
	"datum_art" text,
	"nur_monat" boolean DEFAULT false NOT NULL,
	"los" text,
	"serie" text,
	"eingeraeumt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "vorrat_buchung" ADD COLUMN "chargen" jsonb;--> statement-breakpoint
ALTER TABLE "vorrat_charge" ADD CONSTRAINT "vorrat_charge_vorrat_id_vorrat_id_fk" FOREIGN KEY ("vorrat_id") REFERENCES "public"."vorrat"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vorrat_charge_vorrat_idx" ON "vorrat_charge" USING btree ("vorrat_id","haltbar_bis");--> statement-breakpoint
-- #80: Jede Vorratszeile mit Bestand bekommt eine Charge mit ihrem heutigen Datum.
INSERT INTO "vorrat_charge" ("vorrat_id", "menge", "haltbar_bis", "eingeraeumt_am")
	SELECT "id", "menge", "haltbar_bis", "geaendert_am" FROM "vorrat" WHERE "menge" > 0;--> statement-breakpoint
-- Ohne Bestand gibt es keine Charge, also auch kein Datum (zählte sonst als abgelaufen).
UPDATE "vorrat" SET "haltbar_bis" = NULL WHERE "menge" <= 0 AND "haltbar_bis" IS NOT NULL;
