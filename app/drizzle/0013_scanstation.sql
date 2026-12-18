CREATE TABLE "produkt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"code" text NOT NULL,
	"lebensmittel_id" uuid,
	"bezeichnung" text,
	"marke" text,
	"packung" text,
	"menge" double precision DEFAULT 1 NOT NULL,
	"einheit" text DEFAULT 'Packung' NOT NULL,
	"ort" text,
	"nachschlag" text,
	"nachgeschlagen_am" timestamp with time zone,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "scan_eingang" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"produkt_id" uuid NOT NULL,
	"richtung" text NOT NULL,
	"anzahl" double precision DEFAULT 1 NOT NULL,
	"schluessel" text,
	"station" text,
	"gescannt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vorrat_buchung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"vorrat_id" uuid,
	"lebensmittel_id" uuid NOT NULL,
	"menge" double precision NOT NULL,
	"einheit" text NOT NULL,
	"ort" text,
	"produkt_id" uuid,
	"quelle" text NOT NULL,
	"benutzer_id" uuid,
	"station" text,
	"schluessel" text,
	"anzahl" double precision,
	"je_scan" double precision,
	"zeitpunkt" timestamp with time zone DEFAULT now() NOT NULL,
	"zurueckgenommen_am" timestamp with time zone,
	"zeile_angelegt" boolean DEFAULT false NOT NULL,
	"kauf_id" uuid,
	"posten_zurueck" jsonb,
	"posten_angelegt" uuid
);
--> statement-breakpoint
ALTER TABLE "kauf" ADD COLUMN "eingeraeumt_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "kauf" ADD COLUMN "eingeraeumt_durch" text;--> statement-breakpoint
ALTER TABLE "produkt" ADD CONSTRAINT "produkt_lebensmittel_id_lebensmittel_id_fk" FOREIGN KEY ("lebensmittel_id") REFERENCES "public"."lebensmittel"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "scan_eingang" ADD CONSTRAINT "scan_eingang_produkt_id_produkt_id_fk" FOREIGN KEY ("produkt_id") REFERENCES "public"."produkt"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vorrat_buchung" ADD CONSTRAINT "vorrat_buchung_vorrat_id_vorrat_id_fk" FOREIGN KEY ("vorrat_id") REFERENCES "public"."vorrat"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vorrat_buchung" ADD CONSTRAINT "vorrat_buchung_lebensmittel_id_lebensmittel_id_fk" FOREIGN KEY ("lebensmittel_id") REFERENCES "public"."lebensmittel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vorrat_buchung" ADD CONSTRAINT "vorrat_buchung_produkt_id_produkt_id_fk" FOREIGN KEY ("produkt_id") REFERENCES "public"."produkt"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vorrat_buchung" ADD CONSTRAINT "vorrat_buchung_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "produkt_code_idx" ON "produkt" USING btree ("code");--> statement-breakpoint
CREATE INDEX "produkt_lebensmittel_idx" ON "produkt" USING btree ("lebensmittel_id");--> statement-breakpoint
CREATE UNIQUE INDEX "scan_eingang_schluessel_idx" ON "scan_eingang" USING btree ("schluessel");--> statement-breakpoint
CREATE INDEX "scan_eingang_produkt_idx" ON "scan_eingang" USING btree ("produkt_id");--> statement-breakpoint
CREATE UNIQUE INDEX "vorrat_buchung_schluessel_idx" ON "vorrat_buchung" USING btree ("schluessel");--> statement-breakpoint
CREATE INDEX "vorrat_buchung_zeit_idx" ON "vorrat_buchung" USING btree ("zeitpunkt");--> statement-breakpoint
CREATE INDEX "vorrat_buchung_vorrat_idx" ON "vorrat_buchung" USING btree ("vorrat_id");