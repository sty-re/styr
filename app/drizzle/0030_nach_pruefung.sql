ALTER TABLE "api_schluessel" ADD COLUMN "ueber_id" uuid;--> statement-breakpoint
ALTER TABLE "api_schluessel" ADD CONSTRAINT "api_schluessel_ueber_id_api_schluessel_id_fk" FOREIGN KEY ("ueber_id") REFERENCES "public"."api_schluessel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
-- Ab jetzt steht hier nur noch der SHA-256 der Sitzungs-ID. Umrechnen, damit alle angemeldet bleiben.
UPDATE "sitzung" SET "id" = encode(sha256(convert_to("id", 'UTF8')), 'hex');