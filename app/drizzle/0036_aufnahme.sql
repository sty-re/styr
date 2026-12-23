CREATE TABLE "aufnahme_handlung" (
	"nr" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "aufnahme_handlung_nr_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"aufnahme_id" uuid NOT NULL,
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
ALTER TABLE "aufnahme_handlung" ADD CONSTRAINT "aufnahme_handlung_aufnahme_id_aufnahme_id_fk" FOREIGN KEY ("aufnahme_id") REFERENCES "public"."aufnahme"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "aufnahme_handlung_idx" ON "aufnahme_handlung" USING btree ("aufnahme_id","handlung");