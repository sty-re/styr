-- Einheiten in der Einzahl speichern (2026-12-06, Issue #12).
-- Vorher stand getippt "Dosen" neben "Dose", und Vorrat, Essensplan und
-- Rezept hielten das fuer zwei Einheiten. Die Anzeige passt die Form der
-- Zahl an (lib/menge.ts), gespeichert wird nur noch die Einzahl.
UPDATE "einkaufsposten" AS t SET "einheit" = m.einzahl
FROM (VALUES ('Packungen', 'Packung'), ('Kartons', 'Karton'), ('Kisten', 'Kiste'), ('Dosen', 'Dose'), ('Gläser', 'Glas'), ('Flaschen', 'Flasche'), ('Tüten', 'Tüte'), ('Schalen', 'Schale'), ('Tafeln', 'Tafel'), ('Rollen', 'Rolle'), ('Scheiben', 'Scheibe'), ('Prisen', 'Prise'), ('Zehen', 'Zehe'), ('Köpfe', 'Kopf'), ('Netze', 'Netz'), ('Tassen', 'Tasse'), ('Stangen', 'Stange'), ('Zweige', 'Zweig'), ('Kästen', 'Kasten')) AS m(mehrzahl, einzahl)
WHERE t."einheit" = m.mehrzahl;
--> statement-breakpoint
UPDATE "vorrat" AS t SET "einheit" = m.einzahl
FROM (VALUES ('Packungen', 'Packung'), ('Kartons', 'Karton'), ('Kisten', 'Kiste'), ('Dosen', 'Dose'), ('Gläser', 'Glas'), ('Flaschen', 'Flasche'), ('Tüten', 'Tüte'), ('Schalen', 'Schale'), ('Tafeln', 'Tafel'), ('Rollen', 'Rolle'), ('Scheiben', 'Scheibe'), ('Prisen', 'Prise'), ('Zehen', 'Zehe'), ('Köpfe', 'Kopf'), ('Netze', 'Netz'), ('Tassen', 'Tasse'), ('Stangen', 'Stange'), ('Zweige', 'Zweig'), ('Kästen', 'Kasten')) AS m(mehrzahl, einzahl)
WHERE t."einheit" = m.mehrzahl;
--> statement-breakpoint
UPDATE "rezept_zutat" AS t SET "einheit" = m.einzahl
FROM (VALUES ('Packungen', 'Packung'), ('Kartons', 'Karton'), ('Kisten', 'Kiste'), ('Dosen', 'Dose'), ('Gläser', 'Glas'), ('Flaschen', 'Flasche'), ('Tüten', 'Tüte'), ('Schalen', 'Schale'), ('Tafeln', 'Tafel'), ('Rollen', 'Rolle'), ('Scheiben', 'Scheibe'), ('Prisen', 'Prise'), ('Zehen', 'Zehe'), ('Köpfe', 'Kopf'), ('Netze', 'Netz'), ('Tassen', 'Tasse'), ('Stangen', 'Stange'), ('Zweige', 'Zweig'), ('Kästen', 'Kasten')) AS m(mehrzahl, einzahl)
WHERE t."einheit" = m.mehrzahl;
--> statement-breakpoint
UPDATE "kauf" AS t SET "einheit" = m.einzahl
FROM (VALUES ('Packungen', 'Packung'), ('Kartons', 'Karton'), ('Kisten', 'Kiste'), ('Dosen', 'Dose'), ('Gläser', 'Glas'), ('Flaschen', 'Flasche'), ('Tüten', 'Tüte'), ('Schalen', 'Schale'), ('Tafeln', 'Tafel'), ('Rollen', 'Rolle'), ('Scheiben', 'Scheibe'), ('Prisen', 'Prise'), ('Zehen', 'Zehe'), ('Köpfe', 'Kopf'), ('Netze', 'Netz'), ('Tassen', 'Tasse'), ('Stangen', 'Stange'), ('Zweige', 'Zweig'), ('Kästen', 'Kasten')) AS m(mehrzahl, einzahl)
WHERE t."einheit" = m.mehrzahl;
--> statement-breakpoint
UPDATE "lebensmittel" AS t SET "standard_einheit" = m.einzahl
FROM (VALUES ('Packungen', 'Packung'), ('Kartons', 'Karton'), ('Kisten', 'Kiste'), ('Dosen', 'Dose'), ('Gläser', 'Glas'), ('Flaschen', 'Flasche'), ('Tüten', 'Tüte'), ('Schalen', 'Schale'), ('Tafeln', 'Tafel'), ('Rollen', 'Rolle'), ('Scheiben', 'Scheibe'), ('Prisen', 'Prise'), ('Zehen', 'Zehe'), ('Köpfe', 'Kopf'), ('Netze', 'Netz'), ('Tassen', 'Tasse'), ('Stangen', 'Stange'), ('Zweige', 'Zweig'), ('Kästen', 'Kasten')) AS m(mehrzahl, einzahl)
WHERE t."standard_einheit" = m.mehrzahl;
--> statement-breakpoint
-- Lagen danach zwei Zeilen desselben Lebensmittels am selben Ort in derselben
-- Einheit vor ("2 Dosen" und "1 Dose"), werden sie eine: Mengen addiert, das
-- fruehere Haltbarkeitsdatum und die hoehere Mindestmenge behalten.
UPDATE "vorrat" AS v SET
	"menge" = g.summe,
	"haltbar_bis" = g.haltbar,
	"mindestmenge" = g.mindest
FROM (
	SELECT DISTINCT
		first_value("id") OVER w AS behalten,
		sum("menge") OVER w AS summe,
		min("haltbar_bis") OVER w AS haltbar,
		max("mindestmenge") OVER w AS mindest,
		count(*) OVER w AS anzahl
	FROM "vorrat"
	WINDOW w AS (
		PARTITION BY "lebensmittel_id", coalesce("ort", ''), "einheit"
		ORDER BY "geaendert_am", "id"
		ROWS BETWEEN UNBOUNDED PRECEDING AND UNBOUNDED FOLLOWING
	)
) AS g
WHERE v."id" = g.behalten AND g.anzahl > 1;
--> statement-breakpoint
DELETE FROM "vorrat" AS v
USING (
	SELECT "id", first_value("id") OVER (
		PARTITION BY "lebensmittel_id", coalesce("ort", ''), "einheit"
		ORDER BY "geaendert_am", "id"
	) AS behalten
	FROM "vorrat"
) AS g
WHERE v."id" = g."id" AND g."id" <> g.behalten;
