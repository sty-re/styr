CREATE TABLE "bon_deckung" (
	"buchung_id" uuid NOT NULL,
	"beleg" text NOT NULL,
	"nr" integer NOT NULL,
	"menge" double precision NOT NULL,
	"zaehlt" double precision NOT NULL,
	CONSTRAINT "bon_deckung_buchung_id_beleg_nr_pk" PRIMARY KEY("buchung_id","beleg","nr")
);
--> statement-breakpoint
CREATE TABLE "bon_menge" (
	"beleg" text NOT NULL,
	"nr" integer NOT NULL,
	"kennung" text NOT NULL,
	"menge" double precision NOT NULL,
	"einheit" text NOT NULL,
	"am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bon_menge_beleg_nr_pk" PRIMARY KEY("beleg","nr")
);
--> statement-breakpoint
CREATE TABLE "bon_name" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"laden" text NOT NULL,
	"kennung" text NOT NULL,
	"text" text NOT NULL,
	"lebensmittel_id" uuid,
	"menge" double precision,
	"einheit" text,
	"je_kilo" boolean DEFAULT false NOT NULL,
	"ort" text,
	"anlegen" boolean DEFAULT false NOT NULL,
	"lebensmittel_neu" boolean DEFAULT false NOT NULL,
	"vorher" jsonb,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"zuletzt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "bon_zeile" (
	"beleg" text NOT NULL,
	"nr" integer NOT NULL,
	"lebensmittel_id" uuid NOT NULL,
	"menge" double precision NOT NULL,
	"einheit" text NOT NULL,
	"anzahl" double precision DEFAULT 1 NOT NULL,
	"ort" text,
	"kasse_am" timestamp with time zone NOT NULL,
	"genau" boolean NOT NULL,
	"am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "bon_zeile_beleg_nr_pk" PRIMARY KEY("beleg","nr")
);
--> statement-breakpoint
ALTER TABLE "kauf" ADD COLUMN "beleg" text;--> statement-breakpoint
ALTER TABLE "kauf" ADD COLUMN "beleg_angelegt" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "kauf" ADD COLUMN "posten_zurueck" jsonb;--> statement-breakpoint
ALTER TABLE "kauf" ADD COLUMN "notiert_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "verbindung" ADD COLUMN "schluessel_id" uuid;--> statement-breakpoint
ALTER TABLE "vorrat_buchung" ADD COLUMN "beleg" text;--> statement-breakpoint
ALTER TABLE "bon_deckung" ADD CONSTRAINT "bon_deckung_buchung_id_vorrat_buchung_id_fk" FOREIGN KEY ("buchung_id") REFERENCES "public"."vorrat_buchung"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bon_deckung" ADD CONSTRAINT "bon_deckung_beleg_nr_bon_zeile_beleg_nr_fk" FOREIGN KEY ("beleg","nr") REFERENCES "public"."bon_zeile"("beleg","nr") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bon_name" ADD CONSTRAINT "bon_name_lebensmittel_id_lebensmittel_id_fk" FOREIGN KEY ("lebensmittel_id") REFERENCES "public"."lebensmittel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "bon_zeile" ADD CONSTRAINT "bon_zeile_lebensmittel_id_lebensmittel_id_fk" FOREIGN KEY ("lebensmittel_id") REFERENCES "public"."lebensmittel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "bon_deckung_zeile_idx" ON "bon_deckung" USING btree ("beleg","nr");--> statement-breakpoint
CREATE UNIQUE INDEX "bon_name_idx" ON "bon_name" USING btree ("laden","kennung");--> statement-breakpoint
CREATE INDEX "bon_name_lebensmittel_idx" ON "bon_name" USING btree ("lebensmittel_id");--> statement-breakpoint
CREATE INDEX "bon_zeile_lebensmittel_idx" ON "bon_zeile" USING btree ("lebensmittel_id","kasse_am");--> statement-breakpoint
ALTER TABLE "verbindung" ADD CONSTRAINT "verbindung_schluessel_id_api_schluessel_id_fk" FOREIGN KEY ("schluessel_id") REFERENCES "public"."api_schluessel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vorrat_buchung_beleg_idx" ON "vorrat_buchung" USING btree ("beleg");--> statement-breakpoint
CREATE INDEX "vorrat_buchung_lebensmittel_idx" ON "vorrat_buchung" USING btree ("lebensmittel_id","zeitpunkt");