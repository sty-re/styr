ALTER TABLE "api_schluessel" ALTER COLUMN "benutzer_id" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "api_schluessel" ADD COLUMN "system" boolean DEFAULT false NOT NULL;
