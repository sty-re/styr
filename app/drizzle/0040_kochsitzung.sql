CREATE TABLE "kochsitzung" (
	"rezept_id" uuid PRIMARY KEY NOT NULL,
	"stand" jsonb NOT NULL,
	"geaendert_am" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "rezept" ADD COLUMN "lesart" smallint DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "kochsitzung" ADD CONSTRAINT "kochsitzung_rezept_id_rezept_id_fk" FOREIGN KEY ("rezept_id") REFERENCES "public"."rezept"("id") ON DELETE cascade ON UPDATE no action;