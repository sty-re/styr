ALTER TABLE "api_schluessel" ADD COLUMN "bereich" text DEFAULT 'liste' NOT NULL;--> statement-breakpoint
ALTER TABLE "haushalt" ADD COLUMN "instanz_id" uuid DEFAULT gen_random_uuid() NOT NULL;--> statement-breakpoint
ALTER TABLE "haushalt" ADD COLUMN "name" text;