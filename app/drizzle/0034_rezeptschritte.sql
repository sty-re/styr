CREATE TABLE "aufnahme" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rezept_id" uuid NOT NULL,
	"art" text NOT NULL,
	"schritt_id" uuid,
	"schritt_beginn" timestamp with time zone,
	"begonnen_von" uuid,
	"begonnen_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "aufnahme_art_check" CHECK ("aufnahme"."art" in ('neu', 'nachkochen'))
);
--> statement-breakpoint
CREATE TABLE "rezept_fassung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rezept_id" uuid NOT NULL,
	"nr" integer NOT NULL,
	"name" text,
	"anlass" text NOT NULL,
	"inhalt" jsonb NOT NULL,
	"angelegt_von" uuid,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rezept_fassung_anlass_check" CHECK ("rezept_fassung"."anlass" in ('bearbeitet', 'gekocht', 'aufnahme', 'zurueckgeholt'))
);
--> statement-breakpoint
CREATE TABLE "rezept_schritt" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rezept_id" uuid NOT NULL,
	"position" integer DEFAULT 0 NOT NULL,
	"abschnitt" text,
	"text" text DEFAULT '' NOT NULL,
	"dauer_sekunden" integer,
	"laeuft_allein" boolean DEFAULT false NOT NULL,
	"platz" text,
	"grad" integer,
	"hitze" text,
	"nach" uuid[],
	"bild_id" uuid,
	"unterrezept_id" uuid,
	"unterrezept_faktor" double precision DEFAULT 1 NOT NULL,
	"dauer_gemessen_s" integer,
	CONSTRAINT "rezept_schritt_dauer_check" CHECK ("rezept_schritt"."dauer_sekunden" > 0),
	CONSTRAINT "rezept_schritt_gemessen_check" CHECK ("rezept_schritt"."dauer_gemessen_s" >= 0),
	CONSTRAINT "rezept_schritt_faktor_check" CHECK ("rezept_schritt"."unterrezept_faktor" > 0),
	CONSTRAINT "rezept_schritt_kreis_check" CHECK ("rezept_schritt"."unterrezept_id" <> "rezept_schritt"."rezept_id")
);
--> statement-breakpoint
ALTER TABLE "rezept_schritt_bild" ALTER COLUMN "nr" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "rezept_schritt_bild" ALTER COLUMN "schritt_text" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "essensplan" ADD COLUMN "portionen" integer;--> statement-breakpoint
ALTER TABLE "gekocht" ADD COLUMN "portionen" integer;--> statement-breakpoint
ALTER TABLE "rezept" ADD COLUMN "version" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "rezept" ADD COLUMN "entwurf" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "rezept" ADD COLUMN "variante_von" uuid;--> statement-breakpoint
ALTER TABLE "rezept" ADD COLUMN "geaendert_von" uuid;--> statement-breakpoint
ALTER TABLE "rezept" ADD COLUMN "geaendert_anlass" text;--> statement-breakpoint
ALTER TABLE "rezept_zutat" ADD COLUMN "schritt_id" uuid;--> statement-breakpoint
ALTER TABLE "rezept_zutat" ADD COLUMN "skaliert" boolean DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE "rezept_zutat" ADD COLUMN "ersatz" text;--> statement-breakpoint
ALTER TABLE "rezept_zutat" ADD COLUMN "gemessen" double precision;--> statement-breakpoint
ALTER TABLE "aufnahme" ADD CONSTRAINT "aufnahme_rezept_id_rezept_id_fk" FOREIGN KEY ("rezept_id") REFERENCES "public"."rezept"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aufnahme" ADD CONSTRAINT "aufnahme_schritt_id_rezept_schritt_id_fk" FOREIGN KEY ("schritt_id") REFERENCES "public"."rezept_schritt"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aufnahme" ADD CONSTRAINT "aufnahme_begonnen_von_benutzer_id_fk" FOREIGN KEY ("begonnen_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rezept_fassung" ADD CONSTRAINT "rezept_fassung_rezept_id_rezept_id_fk" FOREIGN KEY ("rezept_id") REFERENCES "public"."rezept"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rezept_fassung" ADD CONSTRAINT "rezept_fassung_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rezept_schritt" ADD CONSTRAINT "rezept_schritt_rezept_id_rezept_id_fk" FOREIGN KEY ("rezept_id") REFERENCES "public"."rezept"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rezept_schritt" ADD CONSTRAINT "rezept_schritt_bild_id_rezept_schritt_bild_id_fk" FOREIGN KEY ("bild_id") REFERENCES "public"."rezept_schritt_bild"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rezept_schritt" ADD CONSTRAINT "rezept_schritt_unterrezept_id_rezept_id_fk" FOREIGN KEY ("unterrezept_id") REFERENCES "public"."rezept"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "aufnahme_rezept_idx" ON "aufnahme" USING btree ("rezept_id");--> statement-breakpoint
CREATE UNIQUE INDEX "rezept_fassung_nr_idx" ON "rezept_fassung" USING btree ("rezept_id","nr");--> statement-breakpoint
CREATE INDEX "rezept_schritt_rezept_idx" ON "rezept_schritt" USING btree ("rezept_id","position");--> statement-breakpoint
CREATE INDEX "rezept_schritt_bild_idx" ON "rezept_schritt" USING btree ("bild_id");--> statement-breakpoint
CREATE INDEX "rezept_schritt_unterrezept_idx" ON "rezept_schritt" USING btree ("unterrezept_id");--> statement-breakpoint
ALTER TABLE "rezept" ADD CONSTRAINT "rezept_variante_von_rezept_id_fk" FOREIGN KEY ("variante_von") REFERENCES "public"."rezept"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rezept" ADD CONSTRAINT "rezept_geaendert_von_benutzer_id_fk" FOREIGN KEY ("geaendert_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rezept_zutat" ADD CONSTRAINT "rezept_zutat_schritt_id_rezept_schritt_id_fk" FOREIGN KEY ("schritt_id") REFERENCES "public"."rezept_schritt"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rezept_zutat_schritt_idx" ON "rezept_zutat" USING btree ("schritt_id");--> statement-breakpoint
ALTER TABLE "essensplan" ADD CONSTRAINT "essensplan_portionen_check" CHECK ("essensplan"."portionen" between 1 and 99);--> statement-breakpoint
ALTER TABLE "rezept" ADD CONSTRAINT "rezept_variante_check" CHECK ("rezept"."variante_von" <> "rezept"."id");--> statement-breakpoint
ALTER TABLE "rezept_zutat" ADD CONSTRAINT "rezept_zutat_gemessen_check" CHECK ("rezept_zutat"."gemessen" >= 0);