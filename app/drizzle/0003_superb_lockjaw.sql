CREATE TABLE "essensplan" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"datum" date NOT NULL,
	"rezept_id" uuid,
	"freitext" text,
	"position" integer DEFAULT 0 NOT NULL,
	"angelegt_von" uuid,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "essensplan" ADD CONSTRAINT "essensplan_rezept_id_rezept_id_fk" FOREIGN KEY ("rezept_id") REFERENCES "public"."rezept"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "essensplan" ADD CONSTRAINT "essensplan_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "essensplan_datum_idx" ON "essensplan" USING btree ("datum");