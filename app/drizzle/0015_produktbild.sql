CREATE TABLE "produkt_bild" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"produkt_id" uuid NOT NULL,
	"daten" "bytea" NOT NULL,
	"typ" text DEFAULT 'image/jpeg' NOT NULL,
	"groesse" integer NOT NULL,
	"quelle" text NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "produkt_bild_produkt_id_unique" UNIQUE("produkt_id")
);
--> statement-breakpoint
ALTER TABLE "produkt" ADD COLUMN "bild_nachschlag" text;--> statement-breakpoint
ALTER TABLE "produkt_bild" ADD CONSTRAINT "produkt_bild_produkt_id_produkt_id_fk" FOREIGN KEY ("produkt_id") REFERENCES "public"."produkt"("id") ON DELETE cascade ON UPDATE no action;