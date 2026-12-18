ALTER TABLE "aufgabe" ADD COLUMN "geaendert_am" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "essensplan" ADD COLUMN "geaendert_am" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "rezept" ADD COLUMN "geaendert_am" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
-- Bestehende Zeilen: geändert, als sie angelegt wurden (Issue #36). Sonst
-- trügen alle den Zeitpunkt der Migration.
UPDATE "aufgabe" SET "geaendert_am" = "angelegt_am";--> statement-breakpoint
UPDATE "essensplan" SET "geaendert_am" = "angelegt_am";--> statement-breakpoint
UPDATE "rezept" SET "geaendert_am" = "angelegt_am";
