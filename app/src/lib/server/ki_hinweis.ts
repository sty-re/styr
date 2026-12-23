/**
 * Beim ersten Mal sagt der Editor jeder Person mit einem Satz, wohin ihre
 * Fotos, Texte und Aufnahmen gehen. Danach nie wieder, außer die Instanz
 * wechselt den Anbieter: Dann stimmte der Satz von damals nicht mehr.
 */
import { eq, sql } from 'drizzle-orm';
import { db } from './db';
import { benutzer, type Benutzer } from './db/schema';
import { ki_konfig, wohin } from './ki_konfig';

export type Art = 'lesen' | 'sprache';
/** Was der Editor davon wissen muss. `wohin` null: im eigenen Netz. `neu`: noch nicht gesagt. */
export type Angebot = { wohin: string | null; neu: boolean };

const merkmal = (art: Art, adresse: string) => `${art}:${new URL(adresse).host}`;

export async function angebot(art: Art, b: Pick<Benutzer, 'kiHinweise'>): Promise<Angebot | null> {
	const k = ki_konfig()[art];
	return k && { wohin: await wohin(k.adresse), neu: !b.kiHinweise.includes(merkmal(art, k.adresse)) };
}

/** Die Person hat den Satz gesehen und trotzdem geschickt. */
export async function hinweis_gesehen(art: Art, b: Pick<Benutzer, 'id' | 'kiHinweise'>): Promise<void> {
	const k = ki_konfig()[art];
	if (!k) return;
	const m = merkmal(art, k.adresse);
	if (b.kiHinweise.includes(m)) return;
	await db
		.update(benutzer)
		.set({ kiHinweise: sql`(select jsonb_agg(distinct x) from jsonb_array_elements(${benutzer.kiHinweise} || ${JSON.stringify([m])}::jsonb) x)` })
		.where(eq(benutzer.id, b.id));
}
