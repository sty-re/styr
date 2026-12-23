ALTER TABLE "benutzer" ADD COLUMN "ki_hinweise" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "rezept" ADD COLUMN "fraglich" jsonb DEFAULT '[]'::jsonb NOT NULL;