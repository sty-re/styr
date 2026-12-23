CREATE TABLE "waage" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"name" text NOT NULL,
	"schluessel_hash" text,
	"koppel_hash" text,
	"koppel_bis" timestamp with time zone,
	"angelegt_von" uuid,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"gekoppelt_am" timestamp with time zone,
	"zuletzt_gesehen" timestamp with time zone,
	"geraet" text,
	"fassung" text,
	"platine" text,
	"akku" integer,
	"laedt" boolean,
	"rssi" integer
);
--> statement-breakpoint
CREATE TABLE "waage_firmware" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"platine" text NOT NULL,
	"fassung" text NOT NULL,
	"daten" "bytea" NOT NULL,
	"groesse" integer NOT NULL,
	"sha256" text NOT NULL,
	"hochgeladen_von" uuid,
	"hochgeladen_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "waage" ADD CONSTRAINT "waage_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "waage_firmware" ADD CONSTRAINT "waage_firmware_hochgeladen_von_benutzer_id_fk" FOREIGN KEY ("hochgeladen_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "waage_schluessel_idx" ON "waage" USING btree ("schluessel_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "waage_koppel_idx" ON "waage" USING btree ("koppel_hash");--> statement-breakpoint
CREATE UNIQUE INDEX "waage_firmware_platine_idx" ON "waage_firmware" USING btree ("platine");