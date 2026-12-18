CREATE TABLE "gekocht" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"rezept_id" uuid NOT NULL,
	"gekocht_am" timestamp with time zone DEFAULT now() NOT NULL,
	"gekocht_von" uuid,
	"erledigt_am" timestamp with time zone,
	"erledigt_von" uuid
);
--> statement-breakpoint
ALTER TABLE "vorrat_buchung" ADD COLUMN "gekocht_id" uuid;--> statement-breakpoint
ALTER TABLE "gekocht" ADD CONSTRAINT "gekocht_rezept_id_rezept_id_fk" FOREIGN KEY ("rezept_id") REFERENCES "public"."rezept"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gekocht" ADD CONSTRAINT "gekocht_gekocht_von_benutzer_id_fk" FOREIGN KEY ("gekocht_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gekocht" ADD CONSTRAINT "gekocht_erledigt_von_benutzer_id_fk" FOREIGN KEY ("erledigt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gekocht_rezept_idx" ON "gekocht" USING btree ("rezept_id","gekocht_am");--> statement-breakpoint
ALTER TABLE "vorrat_buchung" ADD CONSTRAINT "vorrat_buchung_gekocht_id_gekocht_id_fk" FOREIGN KEY ("gekocht_id") REFERENCES "public"."gekocht"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "vorrat_buchung_gekocht_idx" ON "vorrat_buchung" USING btree ("gekocht_id");