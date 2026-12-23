ALTER TABLE "einladung" ADD COLUMN "ueber_id" uuid;--> statement-breakpoint
ALTER TABLE "passwort_link" ADD COLUMN "ueber_id" uuid;--> statement-breakpoint
ALTER TABLE "einladung" ADD CONSTRAINT "einladung_ueber_id_api_schluessel_id_fk" FOREIGN KEY ("ueber_id") REFERENCES "public"."api_schluessel"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "passwort_link" ADD CONSTRAINT "passwort_link_ueber_id_api_schluessel_id_fk" FOREIGN KEY ("ueber_id") REFERENCES "public"."api_schluessel"("id") ON DELETE cascade ON UPDATE no action;