/**
 * Fotos für die Waage (`/waage/v1/bild/schritt/…` und, seit „Entdecken“,
 * `/waage/v1/bild/rezept/…`): JPEG Baseline, auf höchstens `b` × `h`
 * verkleinert, höchstens 150 kB (lib/server/jpeg.ts). In der Adresse
 * steht die Id des Fotos, nicht die des Rezepts: Sie ändert sich mit dem
 * Foto, also darf die Waage es behalten.
 */
import { json } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from './db';
import { rezeptBild, rezeptSchrittBild } from './db/schema';
import { fuer_geraet, JpegFehler } from './jpeg';
import { BILD_BREITE, BILD_HOEHE } from './waage';
import { ist_uuid } from '#lib/uuid';

export type Bildart = 'schritt' | 'rezept';

/** Die zuletzt verkleinerten Fotos; die Waage holt dasselbe oft mehrmals. */
const zwischen = new Map<string, Uint8Array>();
const ZWISCHEN_HOECHSTENS = 12;

const groesse = (x: string | null, standard: number) => {
	const n = Number(x ?? standard);
	return Number.isInteger(n) ? Math.min(1600, Math.max(16, n)) : standard;
};

async function laden(art: Bildart, id: string) {
	const t = art === 'schritt' ? rezeptSchrittBild : rezeptBild;
	const [bild] = await db.select({ daten: t.daten, typ: t.typ }).from(t).where(eq(t.id, id)).limit(1);
	return bild;
}

/** Die Antwort auf `GET /waage/v1/bild/<art>/<id>?b=…&h=…`. */
export async function bild_fuer_waage(art: Bildart, id: string, url: URL): Promise<Response> {
	if (!ist_uuid(id)) return json({ fehler: 'Kein Bild.' }, { status: 404 });
	const b = groesse(url.searchParams.get('b'), BILD_BREITE);
	const h = groesse(url.searchParams.get('h'), BILD_HOEHE);
	const schluessel = `${art}:${id}:${b}x${h}`;
	let aus = zwischen.get(schluessel);
	if (!aus) {
		const bild = await laden(art, id);
		if (!bild) return json({ fehler: 'Kein Bild.' }, { status: 404 });
		if (bild.typ !== 'image/jpeg') return json({ fehler: 'Das Foto ist kein JPEG.' }, { status: 415 });
		try {
			aus = fuer_geraet(new Uint8Array(bild.daten), b, h) ?? undefined;
		} catch (f) {
			if (f instanceof JpegFehler) return json({ fehler: f.message }, { status: 415 });
			throw f;
		}
		if (!aus) return json({ fehler: 'Das Foto passt nicht in 150 kB.' }, { status: 413 });
		zwischen.set(schluessel, aus);
		if (zwischen.size > ZWISCHEN_HOECHSTENS) zwischen.delete(zwischen.keys().next().value!);
	}
	return new Response(new Uint8Array(aus), {
		headers: {
			'content-type': 'image/jpeg',
			'content-length': String(aus.byteLength),
			'cache-control': 'private, max-age=31536000, immutable',
			'x-content-type-options': 'nosniff'
		}
	});
}
