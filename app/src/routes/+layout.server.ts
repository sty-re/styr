import type { LayoutServerLoad } from './$types';
import { eq } from 'drizzle-orm';
import { akzent_oder_standard } from '#lib/akzente';
import { db } from '#lib/server/db';
import { benutzerBild } from '#lib/server/db/schema';
import { bild_adresse } from '#lib/server/benutzerbild';
import { zaehler } from '#lib/server/zaehler';

export const load: LayoutServerLoad = async ({ locals, cookies }) => {
	const basis = locals.ingressPfad ?? '';
	if (!locals.benutzer) return { basis };
	// Vor den Abfragen: Was danach geschieht, wissen diese Daten vielleicht nicht mehr (lib/live.ts).
	const stand = Date.now();
	// Das Bild liefert Styr selbst aus (lib/server/abgleich.ts); die
	// Adresse beim Anbieter kommt nie in den Browser.
	const [bild] = await db
		.select({ geholtAm: benutzerBild.geholtAm })
		.from(benutzerBild)
		.where(eq(benutzerBild.benutzerId, locals.benutzer.id));
	return {
		basis,
		benutzer: {
			id: locals.benutzer.id,
			anzeigename: locals.benutzer.anzeigename,
			benutzername: locals.benutzer.benutzername,
			bildUrl: bild_adresse(locals.benutzer.id, bild?.geholtAm),
			farbe: locals.benutzer.farbe,
			akzent: akzent_oder_standard(locals.benutzer.akzent),
			/** Zubereitung als Zeitleiste zum Abhaken (2026-12-06, Einstellungen). */
			schritteAbhaken: locals.benutzer.schritteAbhaken
		},
		/** Zahlen neben den Einträgen der Seitenleiste (lib/server/zaehler.ts). */
		zaehler: await zaehler(),
		/** Wann diese Daten geladen wurden: „Stand HH:MM“ ohne Netz (Verbindung.svelte). */
		stand,
		/** Seitenleiste am iPad eingeklappt? Je Gerät im Cookie (routes/+layout.svelte). */
		seitenleiste: cookies.get('styr_seitenleiste') === 'zu' ? ('zu' as const) : ('auf' as const)
	};
};
