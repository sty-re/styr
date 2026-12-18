import { desc, eq } from 'drizzle-orm';
import { fail, redirect } from '@sveltejs/kit';
import type { Actions, PageServerLoad } from './$types';
import { VAPID_PUBLIC_KEY } from '$app/env/public';
import { db } from '#lib/server/db';
import { benutzer, pushAnmeldung } from '#lib/server/db/schema';
import { push_bereit } from '#lib/server/push';
import { MORGENZEITEN, tag_berlin, uhrzeit_berlin } from '#lib/server/morgen';
import { abo_token } from '#lib/server/kalender_abo';

/**
 * Mitteilungen (2026-12-04, Paket C; seit 2026-12-06 die
 * Morgenmitteilung zum Essen, lib/server/morgen.ts; seit 2026-12-14 auch
 * abgelaufene Timer beim Kochen, lib/server/kochen.ts). Was gemeldet wird, gilt je Person
 * und auf allen ihren Geräten; ob ein Gerät überhaupt etwas bekommt,
 * entscheidet seine Anmeldung ("Dieses Gerät"), weil iOS die Erlaubnis
 * je Gerät vergibt.
 */
export const load: PageServerLoad = async ({ locals }) => {
	// Ohne VAPID-Schlüssel gibt es keine Mitteilungen und keine Seite dafür.
	if (!push_bereit()) redirect(303, '/einstellungen');
	const b = locals.benutzer!;
	const geraete = await db
		.select({
			id: pushAnmeldung.id,
			geraetename: pushAnmeldung.geraetename,
			zuletztBenutztAm: pushAnmeldung.zuletztBenutztAm
		})
		.from(pushAnmeldung)
		.where(eq(pushAnmeldung.benutzerId, b.id))
		.orderBy(desc(pushAnmeldung.angelegtAm));

	return {
		push_eingerichtet: push_bereit(),
		push_schluessel: VAPID_PUBLIC_KEY ?? null,
		geraete: geraete.map((g) => ({
			...g,
			zuletztBenutztAm: g.zuletztBenutztAm ? g.zuletztBenutztAm.toISOString() : null
		})),
		melden: {
			morgens: b.meldenMorgens,
			timer: b.meldenTimer,
			um: b.morgensUm
		},
		zeiten: MORGENZEITEN,
		abo: (await abo_token()) !== null
	};
};

const SCHALTER = {
	morgens: 'meldenMorgens',
	timer: 'meldenTimer'
} as const;

/**
 * Wer die Morgenmitteilung einschaltet oder die Uhrzeit verlegt, nachdem
 * sie heute schon vorbei ist, bekommt sie nicht sofort nachgereicht,
 * sondern ab morgen. Sonst klingelt es um halb drei nachmittags mit
 * dem Mittagessen.
 */
function heute_schon_vorbei(um: string, jetzt = new Date()) {
	return uhrzeit_berlin(jetzt) >= um ? tag_berlin(jetzt) : undefined;
}

export const actions: Actions = {
	schalten: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		const daten = await request.formData();
		const welcher = String(daten.get('welcher') ?? '');
		if (!(welcher in SCHALTER)) return fail(400, { fehler: 'Diesen Schalter gibt es nicht.' });
		const an = daten.get('an') === 'an';
		const spalte = SCHALTER[welcher as keyof typeof SCHALTER];

		const satz: Partial<typeof benutzer.$inferInsert> = { [spalte]: an };
		if (welcher === 'morgens' && an) {
			const vorbei = heute_schon_vorbei(locals.benutzer.morgensUm);
			if (vorbei) satz.morgensGesendetFuer = vorbei;
		}
		await db.update(benutzer).set(satz).where(eq(benutzer.id, locals.benutzer.id));
		return { erfolg: true };
	},

	uhrzeit: async ({ request, locals }) => {
		if (!locals.benutzer) return fail(401);
		const um = String((await request.formData()).get('um') ?? '');
		if (!MORGENZEITEN.includes(um)) return fail(400, { fehler: 'Bitte eine Viertelstunde zwischen 5 und 11 Uhr.' });
		const vorbei = heute_schon_vorbei(um);
		await db
			.update(benutzer)
			.set({ morgensUm: um, ...(vorbei ? { morgensGesendetFuer: vorbei } : {}) })
			.where(eq(benutzer.id, locals.benutzer.id));
		return { erfolg: true };
	}
};
