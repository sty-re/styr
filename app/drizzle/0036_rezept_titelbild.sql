-- Das Titelbild wird ein Feld im Rezeptdokument, seine Bytes ziehen zu den übrigen Fotos (docs/architektur.md).
ALTER TABLE "rezept" ADD COLUMN "bild_id" uuid;--> statement-breakpoint
ALTER TABLE "rezept" ADD COLUMN "sicherungen" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "rezept" ADD CONSTRAINT "rezept_bild_id_rezept_schritt_bild_id_fk" FOREIGN KEY ("bild_id") REFERENCES "public"."rezept_schritt_bild"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
-- Die Ids bleiben: Daran erkennen Browser und Waage, dass es dasselbe Bild ist.
INSERT INTO "rezept_schritt_bild" ("id", "rezept_id", "daten", "typ", "groesse", "angelegt_am")
	SELECT "id", "rezept_id", "daten", "typ", "groesse", "angelegt_am" FROM "rezept_bild";--> statement-breakpoint
UPDATE "rezept" SET "bild_id" = b."id" FROM "rezept_bild" b WHERE b."rezept_id" = "rezept"."id";--> statement-breakpoint
-- Frühere Fassungen sagten nichts zum Titelbild. Wer eine zurückholt, behält das heutige.
UPDATE "rezept_fassung" SET "inhalt" = "rezept_fassung"."inhalt" || jsonb_build_object('bildId', r."bild_id") FROM "rezept" r WHERE r."id" = "rezept_fassung"."rezept_id";--> statement-breakpoint
DROP TABLE "rezept_bild";
