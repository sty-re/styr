-- Anmeldung ohne festen Anbieter: Die Spalte heißt neutral, die Werte bleiben.
ALTER TABLE "benutzer" RENAME COLUMN "authentik_sub" TO "oidc_sub";--> statement-breakpoint
ALTER TABLE "benutzer" ALTER COLUMN "oidc_sub" DROP NOT NULL;--> statement-breakpoint
ALTER INDEX "benutzer_authentik_sub_idx" RENAME TO "benutzer_oidc_sub_idx";--> statement-breakpoint
CREATE TABLE "einladung" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"token_hash" text NOT NULL,
	"angelegt_von" uuid NOT NULL,
	"angelegt_am" timestamp with time zone DEFAULT now() NOT NULL,
	"laeuft_ab_am" timestamp with time zone NOT NULL,
	"eingeloest_von" uuid,
	"eingeloest_am" timestamp with time zone,
	CONSTRAINT "einladung_token_hash_unique" UNIQUE("token_hash")
);
--> statement-breakpoint
ALTER TABLE "benutzer" ADD COLUMN "passwort_hash" text;--> statement-breakpoint
ALTER TABLE "benutzer_bild" ADD COLUMN "eigen" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "einladung" ADD CONSTRAINT "einladung_angelegt_von_benutzer_id_fk" FOREIGN KEY ("angelegt_von") REFERENCES "public"."benutzer"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "einladung" ADD CONSTRAINT "einladung_eingeloest_von_benutzer_id_fk" FOREIGN KEY ("eingeloest_von") REFERENCES "public"."benutzer"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "benutzer_lokal_name_idx" ON "benutzer" USING btree (lower("benutzername")) WHERE "benutzer"."passwort_hash" is not null;