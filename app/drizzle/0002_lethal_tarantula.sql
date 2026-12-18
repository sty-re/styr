CREATE TABLE "rezept_bild" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rezept_id" uuid NOT NULL,
	"daten" "bytea" NOT NULL,
	"typ" text DEFAULT 'image/jpeg' NOT NULL,
	"groesse" integer NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rezept_bild_rezept_id_unique" UNIQUE("rezept_id")
);
--> statement-breakpoint
ALTER TABLE "rezept_bild" ADD CONSTRAINT "rezept_bild_rezept_id_rezept_id_fk" FOREIGN KEY ("rezept_id") REFERENCES "public"."rezept"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rezept" DROP COLUMN "bild_pfad";