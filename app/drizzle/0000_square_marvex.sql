CREATE TABLE "aufgabe" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"titel" text NOT NULL,
	"notiz" text,
	"faellig_am" timestamp with time zone,
	"zugewiesen_an" uuid,
	"angelegt_von" uuid,
	"erledigt_am" timestamp with time zone,
	"erledigt_von" uuid,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "benutzer" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"authentik_sub" text NOT NULL,
	"benutzername" text NOT NULL,
	"anzeigename" text NOT NULL,
	"email" text,
	"farbe" text DEFAULT '#1b3fa8' NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"zuletzt_gesehen_am" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "einkaufsposten" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lebensmittel_id" uuid,
	"freitext" text,
	"menge" double precision,
	"einheit" text,
	"notiz" text,
	"erledigt" boolean DEFAULT false NOT NULL,
	"erledigt_am" timestamp with time zone,
	"erledigt_von" uuid,
	"hinzugefuegt_von" uuid,
	"hinzugefuegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"ha_uid" text
);
--> statement-breakpoint
CREATE TABLE "lebensmittel" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"kategorie" text DEFAULT 'sonstiges' NOT NULL,
	"standard_einheit" text DEFAULT 'Stück' NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "push_anmeldung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"benutzer_id" uuid NOT NULL,
	"endpunkt" text NOT NULL,
	"p256dh" text NOT NULL,
	"auth" text NOT NULL,
	"geraetename" text,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"zuletzt_benutzt_am" timestamp with time zone
);
--> statement-breakpoint
CREATE TABLE "rezept" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"titel" text NOT NULL,
	"beschreibung" text,
	"portionen" integer DEFAULT 4 NOT NULL,
	"dauer_minuten" integer,
	"anleitung" text,
	"quelle" text,
	"bild_pfad" text,
	"angelegt_von" uuid,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "rezept_zutat" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rezept_id" uuid NOT NULL,
	"lebensmittel_id" uuid,
	"freitext" text,
	"menge" double precision,
	"einheit" text,
	"position" integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE TABLE "sitzung" (
	"id" text PRIMARY KEY NOT NULL,
	"benutzer_id" uuid NOT NULL,
	"laeuft_ab_am" timestamp with time zone NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "vorrat" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"lebensmittel_id" uuid NOT NULL,
	"menge" double precision DEFAULT 0 NOT NULL,
	"einheit" text NOT NULL,
	"mindestmenge" double precision,
	"haltbar_bis" timestamp with time zone,
	"ort" text,
	"notiz" text,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL,
	"geaendert_von" uuid
);
--> statement-breakpoint
ALTER TABLE "aufgabe" ADD CONSTRAINT "aufgabe_zugewiesen_an_benutzer_id_fk" FOREIGN KEY ("zugewiesen_an") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aufgabe" ADD CONSTRAINT "aufgabe_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "aufgabe" ADD CONSTRAINT "aufgabe_erledigt_von_benutzer_id_fk" FOREIGN KEY ("erledigt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einkaufsposten" ADD CONSTRAINT "einkaufsposten_lebensmittel_id_lebensmittel_id_fk" FOREIGN KEY ("lebensmittel_id") REFERENCES "public"."lebensmittel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einkaufsposten" ADD CONSTRAINT "einkaufsposten_erledigt_von_benutzer_id_fk" FOREIGN KEY ("erledigt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einkaufsposten" ADD CONSTRAINT "einkaufsposten_hinzugefuegt_von_benutzer_id_fk" FOREIGN KEY ("hinzugefuegt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "push_anmeldung" ADD CONSTRAINT "push_anmeldung_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rezept" ADD CONSTRAINT "rezept_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rezept_zutat" ADD CONSTRAINT "rezept_zutat_rezept_id_rezept_id_fk" FOREIGN KEY ("rezept_id") REFERENCES "public"."rezept"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rezept_zutat" ADD CONSTRAINT "rezept_zutat_lebensmittel_id_lebensmittel_id_fk" FOREIGN KEY ("lebensmittel_id") REFERENCES "public"."lebensmittel"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "sitzung" ADD CONSTRAINT "sitzung_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vorrat" ADD CONSTRAINT "vorrat_lebensmittel_id_lebensmittel_id_fk" FOREIGN KEY ("lebensmittel_id") REFERENCES "public"."lebensmittel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "vorrat" ADD CONSTRAINT "vorrat_geaendert_von_benutzer_id_fk" FOREIGN KEY ("geaendert_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "aufgabe_zugewiesen_idx" ON "aufgabe" USING btree ("zugewiesen_an");--> statement-breakpoint
CREATE INDEX "aufgabe_faellig_idx" ON "aufgabe" USING btree ("faellig_am");--> statement-breakpoint
CREATE UNIQUE INDEX "benutzer_authentik_sub_idx" ON "benutzer" USING btree ("authentik_sub");--> statement-breakpoint
CREATE INDEX "einkaufsposten_erledigt_idx" ON "einkaufsposten" USING btree ("erledigt");--> statement-breakpoint
CREATE UNIQUE INDEX "lebensmittel_name_idx" ON "lebensmittel" USING btree ("name");--> statement-breakpoint
CREATE UNIQUE INDEX "push_endpunkt_idx" ON "push_anmeldung" USING btree ("endpunkt");--> statement-breakpoint
CREATE INDEX "rezept_zutat_rezept_idx" ON "rezept_zutat" USING btree ("rezept_id");--> statement-breakpoint
CREATE INDEX "sitzung_benutzer_idx" ON "sitzung" USING btree ("benutzer_id");--> statement-breakpoint
CREATE INDEX "vorrat_lebensmittel_idx" ON "vorrat" USING btree ("lebensmittel_id");--> statement-breakpoint
CREATE INDEX "vorrat_haltbar_idx" ON "vorrat" USING btree ("haltbar_bis");