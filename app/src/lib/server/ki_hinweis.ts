/**
 * Beim ersten Mal sagt Styr jeder Person mit einem Satz, wohin ihre Fotos,
 * Texte und Aufnahmen gehen. Danach nie wieder, außer die Instanz wechselt
 * einen Empfänger: Dann stimmte der Satz von damals nicht mehr.
 *
 * **Ein Hinweis gilt für einen Vorgang und nennt alle seine Empfänger.** Was
 * jemand spricht, schreibt einer auf, und den Text kann ein anderer lesen.
 * Die Seite schickt mit, welche sie gezeigt hat (`x-styr-ziel`). Sind heute
 * andere eingerichtet, etwa bei einem Tab von gestern, geht nichts hinaus.
 */
import { createHash } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { json } from '@sveltejs/kit';
import type { Angebot, Angebote, Art } from '#lib/ki_hinweise.svelte';
import { db } from './db';
import { benutzer, type Benutzer } from './db/schema';
import { ki_konfig, wohin } from './ki_konfig';

const host = (adresse: string) => new URL(adresse).host;

/** Die Empfänger eines Vorgangs, wie sie an der Person gemerkt werden. null: nicht eingerichtet. */
function merkmal(art: Art): string | null {
	const { lesen, sprache } = ki_konfig();
	if (art === 'lesen') return lesen && `lesen:${host(lesen.adresse)}`;
	return sprache && `sprache:${host(sprache.adresse)}${lesen ? `+${host(lesen.adresse)}` : ''}`;
}
/** Was die Seite davon bekommt: Die Adresse eines Servers im eigenen Netz muss sie nicht kennen. */
const ziel = (m: string) => createHash('sha256').update(m).digest('hex').slice(0, 16);

export async function angebot(art: Art, b: Pick<Benutzer, 'kiHinweise'>): Promise<Angebot | null> {
	const { lesen, sprache } = ki_konfig();
	const m = merkmal(art);
	if (!m) return null;
	const mehr = { neu: !b.kiHinweise.includes(m), ziel: ziel(m) };
	if (art === 'lesen') return { wohin: await wohin(lesen!.adresse), ...mehr };
	return { wohin: await wohin(sprache!.adresse), ...(lesen ? { danach: await wohin(lesen.adresse) } : {}), ...mehr };
}
export const angebote = async (b: Pick<Benutzer, 'kiHinweise'> | undefined): Promise<Angebote> =>
	b ? { lesen: await angebot('lesen', b), sprache: await angebot('sprache', b) } : { lesen: null, sprache: null };

/**
 * Hat die Person die heutigen Empfänger gesehen? `arten`: Vorgänge, zu denen
 * die Anfrage gehören kann. Dann merkt es sich das und gibt null zurück,
 * sonst die Antwort, mit der die Seite noch einmal fragt.
 */
export async function hinweis_pruefen(anfrage: Request, arten: readonly Art[], b: Pick<Benutzer, 'id' | 'kiHinweise'>): Promise<Response | null> {
	const gezeigt = anfrage.headers.get('x-styr-ziel');
	const m = arten.map(merkmal).find((x) => x !== null && ziel(x) === gezeigt);
	if (!m) return json({ hinweis: await angebote(b) }, { status: 409 });
	if (!b.kiHinweise.includes(m))
		await db
			.update(benutzer)
			.set({ kiHinweise: sql`(select jsonb_agg(distinct x) from jsonb_array_elements(${benutzer.kiHinweise} || ${JSON.stringify([m])}::jsonb) x)` })
			.where(eq(benutzer.id, b.id));
	return null;
}
