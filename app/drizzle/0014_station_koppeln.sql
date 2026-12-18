CREATE TABLE "station" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"ort" text DEFAULT 'hwr' NOT NULL,
	"schluessel_hash" text,
	"koppel_hash" text,
	"koppel_bis" timestamp with time zone,
	"angelegt_von" uuid,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"gekoppelt_am" timestamp with time zone,
	"zuletzt_gesehen" timestamp with time zone
);
--> statement-breakpoint
ALTER TABLE "station" ADD CONSTRAINT "station_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "station_schluessel_idx" ON "station" USING btree ("schluessel_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "station_koppel_idx" ON "station" USING btree ("koppel_hash");