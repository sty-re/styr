CREATE TABLE "lagerort" (
	"schluessel" text PRIMARY KEY NOT NULL,
	"name" text NOT NULL,
	"rang" integer DEFAULT 0 NOT NULL,
	"vorauswahl" boolean DEFAULT false NOT NULL
);
--> statement-breakpoint
-- Die bisher festen Orte aus lib/orte.ts. Eine bestehende Installation
-- behält „HWR“, eine frische heißt den ersten Ort „Vorratsraum“.
INSERT INTO "lagerort" ("schluessel", "name", "rang", "vorauswahl") VALUES
	('hwr', CASE WHEN EXISTS (SELECT 1 FROM "benutzer") THEN 'HWR' ELSE 'Vorratsraum' END, 0, false),
	('kueche', 'Küche', 1, true),
	('tiefkuehler', 'Tiefkühler', 2, false),
	('sonstiges', 'Sonstiges', 3, false);
