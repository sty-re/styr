CREATE TABLE "aufnahme_handlung" (
	"nr" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "aufnahme_handlung_nr_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"rezept_id" uuid NOT NULL,
	"handlung" text NOT NULL,
	"was" text NOT NULL,
	"gewogen" integer,
	"vorher" jsonb,
	"nachher" jsonb
);
--> statement-breakpoint
ALTER TABLE "aufnahme" ADD COLUMN "lage" jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "aufnahme" ADD COLUMN "vorlage" jsonb;--> statement-breakpoint
ALTER TABLE "aufnahme" ADD COLUMN "zuletzt_am" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "aufnahme_handlung" ADD CONSTRAINT "aufnahme_handlung_rezept_id_rezept_id_fk" FOREIGN KEY ("rezept_id") REFERENCES "public"."rezept"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "aufnahme_handlung_idx" ON "aufnahme_handlung" USING btree ("rezept_id","handlung");