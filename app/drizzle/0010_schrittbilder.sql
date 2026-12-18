CREATE TABLE "rezept_schritt_bild" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rezept_id" uuid NOT NULL,
	"nr" integer NOT NULL,
	"schritt_text" text NOT NULL,
	"daten" "bytea" NOT NULL,
	"typ" text DEFAULT 'image/jpeg' NOT NULL,
	"groesse" integer NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "schritte_abhaken" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "rezept_schritt_bild" ADD CONSTRAINT "rezept_schritt_bild_rezept_id_rezept_id_fk" FOREIGN KEY ("rezept_id") REFERENCES "public"."rezept"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "rezept_schritt_bild_rezept_idx" ON "rezept_schritt_bild" USING btree ("rezept_id");