/**
 * POST /api/v1/essensplan/auf-die-liste – setzt fehlende Zutaten für einen
 * Zeitraum (`von`/`bis`, Standard ab heute 7 Tage) oder ein einzelnes Rezept
 * (`rezept_id`) über `auf_die_liste()` auf die Einkaufsliste.
 */
import { json } from '@sveltejs/kit';
import { and, eq } from 'drizzle-orm';
import type { RequestHandler } from './$types';
import { db } from '#lib/server/db';
import { rezept } from '#lib/server/db/schema';
import { json_objekt, v1_zugang } from '#lib/server/api_v1';
import { auf_die_liste, bedarf_fuer, bedarf_fuer_rezept } from '#lib/server/essensplan';
import { liste_geaendert } from '#lib/server/live';
import { ab_heute, heute_als_text, tag_gueltig, tag_verschieben } from '#lib/termine';
import { ist_uuid } from '#lib/uuid';

const MAX_TAGE = 90;

export const POST: RequestHandler = async ({ request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

	const koerper = await json_objekt(request, { optional: true });
	if (!koerper.ok) return koerper.antwort;
	const d = koerper.daten;

	let bedarf;
	if ('rezept_id' in d && d.rezept_id !== undefined && d.rezept_id !== null) {
		if (typeof d.rezept_id !== 'string' || !ist_uuid(d.rezept_id.trim())) {
			return json({ fehler: 'Ungültige rezept_id.' }, { status: 400 });
		}
		const rezeptId = d.rezept_id.trim();
		const [r] = await db.select({ id: rezept.id }).from(rezept).where(and(eq(rezept.id, rezeptId), eq(rezept.entwurf, false))).limit(1);
		if (!r) return json({ fehler: 'Dieses Rezept gibt es nicht.' }, { status: 404 });
		bedarf = await bedarf_fuer_rezept(rezeptId);
	} else {
		const heute = heute_als_text();
		const von = typeof d.von === 'string' && d.von.trim() ? d.von.trim() : heute;
		const bis = typeof d.bis === 'string' && d.bis.trim() ? d.bis.trim() : tag_verschieben(von, 6);
		if (!tag_gueltig(von) || !tag_gueltig(bis)) {
			return json({ fehler: '„von“ und „bis“ müssen gültige Tage im Format JJJJ-MM-TT sein.' }, { status: 400 });
		}
		if (bis < von) return json({ fehler: '„bis“ darf nicht vor „von“ liegen.' }, { status: 400 });
		const tage: string[] = [];
		let cur = von;
		while (cur <= bis && tage.length <= MAX_TAGE) {
			tage.push(cur);
			cur = tag_verschieben(cur, 1);
		}
		if (tage.length > MAX_TAGE) {
			return json({ fehler: `Zeitraum darf höchstens ${MAX_TAGE} Tage umfassen.` }, { status: 400 });
		}
		bedarf = await bedarf_fuer(ab_heute(tage, heute));
	}

	const eingetragen = await auf_die_liste(bedarf, zugang.benutzerId);
	if (eingetragen > 0) liste_geaendert();
	return json({ eingetragen });
};
