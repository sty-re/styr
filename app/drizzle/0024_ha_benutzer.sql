ALTER TABLE "benutzer" ADD COLUMN "ha_benutzer_id" text;--> statement-breakpoint
CREATE UNIQUE INDEX "benutzer_ha_benutzer_id_idx" ON "benutzer" USING btree ("ha_benutzer_id");