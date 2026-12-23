/**
 * Beim ersten Mal sagt Styr jeder Person mit einem Satz, wohin ihre Fotos,
 * Texte und Aufnahmen gehen. Danach nie wieder, außer die Instanz wechselt
 * einen Empfänger: Dann stimmte der Satz von damals nicht mehr.
 *
 * Ob etwas hinausgeht, entscheidet `freigeben()` (ki_freigabe.ts). Hier steht,
 * was die Seiten dafür zeigen und was sich Styr davon an der Person merkt.
 */
import { eq, sql } from 'drizzle-orm';
import { json } from '@sveltejs/kit';
import type { Angebot, Angebote, Art } from '#lib/ki_hinweise.svelte';
import { db } from './db';
import { benutzer, type Benutzer } from './db/schema';
import { empfaenger, FalscheEmpfaenger, freigeben, type Freigabe } from './ki_freigabe';
import { ki_konfig, wohin } from './ki_konfig';

export async function angebot(art: Art, b: Pick<Benutzer, 'kiHinweise'>): Promise<Angebot | null> {
	const { lesen, sprache } = ki_konfig();
	const e = await empfaenger(art);
	if (!e) return null;
	const mehr = { neu: !b.kiHinweise.includes(e.merkmal), ziel: e.kennung };
	if (art === 'lesen') return { wohin: await wohin(lesen!.adresse), ...mehr };
	return { wohin: await wohin(sprache!.adresse), ...(lesen ? { danach: await wohin(lesen.adresse) } : {}), ...mehr };
}
export const angebote = async (b: Pick<Benutzer, 'kiHinweise'> | undefined): Promise<Angebote> =>
	b ? { lesen: await angebot('lesen', b), sprache: await angebot('sprache', b) } : { lesen: null, sprache: null };

/**
 * Die Freigabe für eine Anfrage aus dem Browser: Im Kopf `x-styr-ziel` steht,
 * welchen Hinweis die Person gesehen hat. Dann merkt sich Styr das. Sonst kommt
 * die Antwort, mit der die Seite noch einmal fragt. `arten`: Vorgänge, zu denen
 * die Anfrage gehören kann.
 */
export async function freigabe_der_seite(anfrage: Request, arten: readonly [Art, ...Art[]], b: Pick<Benutzer, 'id' | 'kiHinweise'>): Promise<Freigabe | Response> {
	let f: Freigabe;
	try {
		f = await freigeben(arten, anfrage.headers.get('x-styr-ziel'));
	} catch (x) {
		if (x instanceof FalscheEmpfaenger) return json({ hinweis: await angebote(b) }, { status: 409 });
		throw x;
	}
	if (!b.kiHinweise.includes(f.merkmal))
		await db
			.update(benutzer)
			.set({ kiHinweise: sql`(select jsonb_agg(distinct x) from jsonb_array_elements(${benutzer.kiHinweise} || ${JSON.stringify([f.merkmal])}::jsonb) x)` })
			.where(eq(benutzer.id, b.id));
	return f;
}
