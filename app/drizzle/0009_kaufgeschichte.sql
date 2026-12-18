CREATE TABLE "kauf" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lebensmittel_id" uuid NOT NULL,
	"posten_id" uuid,
	"menge" double precision,
	"einheit" text,
	"gekauft_am" timestamp with time zone DEFAULT now() NOT NULL,
	"gekauft_von" uuid
);
--> statement-breakpoint
ALTER TABLE "lebensmittel" ADD COLUMN "vorschlag_pause_bis" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "kauf" ADD CONSTRAINT "kauf_lebensmittel_id_lebensmittel_id_fk" FOREIGN KEY ("lebensmittel_id") REFERENCES "public"."lebensmittel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "kauf" ADD CONSTRAINT "kauf_gekauft_von_benutzer_id_fk" FOREIGN KEY ("gekauft_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "kauf_lebensmittel_idx" ON "kauf" USING btree ("lebensmittel_id","gekauft_am");--> statement-breakpoint
CREATE UNIQUE INDEX "kauf_posten_idx" ON "kauf" USING btree ("posten_id");--> statement-breakpoint
-- Was beim Einspielen schon abgehakt im Wagen liegt, zählt als Kauf.
INSERT INTO "kauf" ("lebensmittel_id", "posten_id", "menge", "einheit", "gekauft_am", "gekauft_von")
SELECT "lebensmittel_id", "id", "menge", "einheit", coalesce("erledigt_am", now()), "erledigt_von"
FROM "einkaufsposten" WHERE "erledigt" AND "lebensmittel_id" IS NOT NULL;
