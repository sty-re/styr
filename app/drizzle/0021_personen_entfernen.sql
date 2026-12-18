CREATE TABLE "passwort_link" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"benutzer_id" uuid NOT NULL,
	"angelegt_von" uuid,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"laeuft_ab_am" timestamp with time zone NOT NULL,
	"eingeloest_am" timestamp with time zone,
	CONSTRAINT "passwort_link_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "entfernt_am" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "passwort_link" ADD CONSTRAINT "passwort_link_benutzer_id_benutzer_id_fk" FOREIGN KEY ("benutzer_id") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "passwort_link" ADD CONSTRAINT "passwort_link_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;