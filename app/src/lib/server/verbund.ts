/**
 * Verbund mit Pleje, der App für die Pflege von Haus und Technik
 * (docs/api.md › Verbund).
 *
 * Einmal verbinden genügt, danach kennen sich beide: Wer hier Adresse und
 * Schlüssel von Pleje einträgt, meldet Styr gleich dort an und stellt dafür
 * einen Systemschlüssel aus. Umgekehrt nimmt `annehmen()` entgegen, was
 * Pleje über `POST /api/v1/verbund` schickt.
 *
 * Was daraus wird: Pleje zählt den Vorrat an Batterien und setzt Fehlendes
 * auf die Einkaufsliste, Styr zeigt auf „Heute“, was zu pflegen ist
 * (lib/server/pflege.ts).
 */
import { and, eq } from 'drizzle-orm';
import { EIGENE_ADRESSE } from '$app/env/private';
import { db } from './db';
import { verbindung } from './db/schema';
import { aeltere_loeschen, schluessel_da, schluessel_verwerfen, system_schluessel_anlegen, verbund_schluessel_loeschen, type Herkunft, type SchluesselHerkunft } from './api_schluessel';
import { instanz_info } from './haushalt';
import { direkte_origin_lesen } from './ingress';
import { grund as grund_von } from './log';
import { pflege_vergessen, pleje_lesen } from './pflege';
import { adresse_glatt, pleje_deuten, type PlejeInfo } from '#lib/verbund';

/** Mit einem Satz für die Oberfläche oder die Schnittstelle. */
export class VerbundFehler extends Error {
	constructor(
		nachricht: string,
		readonly status = 400
	) {
		super(nachricht);
	}
}

export type Zugang = { url: string; schluessel: string };
export const kopf = (z: Zugang) => ({ Authorization: `Bearer ${z.schluessel}`, 'Content-Type': 'application/json' });

/** Umleitungen folgt Styr nicht, der Schlüssel bleibt beim Ziel. */
async function nachfragen(z: Zugang) {
	try {
		const r = await fetch(`${z.url}/api/v1/info`, { headers: kopf(z), redirect: 'manual', signal: AbortSignal.timeout(5000) });
		return pleje_deuten(r.status, await r.json().catch(() => null));
	} catch (f) {
		console.warn('Styr: Pleje nicht erreichbar:', grund_von(f));
		return { fehler: 'Unter dieser Adresse antwortet niemand.' };
	}
}

async function pruefen(roh: { url: string; schluessel: string }): Promise<{ zugang: Zugang; info: PlejeInfo }> {
	const url = adresse_glatt(roh.url);
	if (!url) throw new VerbundFehler('Bitte die Adresse von Pleje angeben, etwa https://pleje.example.net.');
	const schluessel = roh.schluessel.trim();
	// Ein Kopfzeilenwert: ohne Umbrüche und Sonderzeichen.
	if (!/^[\x21-\x7e]{1,1000}$/.test(schluessel)) throw new VerbundFehler('Bitte den Schlüssel aus Pleje eingeben, ohne Leerzeichen.');
	const r = await nachfragen({ url, schluessel });
	if ('fehler' in r) throw new VerbundFehler(r.fehler, 422);
	return { zugang: { url, schluessel }, info: r.info };
}

async function sichern(werte: Omit<typeof verbindung.$inferInsert, 'app' | 'geaendertAm'>) {
	const neu = { ...werte, geaendertAm: new Date() };
	await db.insert(verbindung).values({ app: 'pleje', ...neu }).onConflictDoUpdate({ target: verbindung.app, set: neu });
	pflege_vergessen();
}

/**
 * Nur eins zur Zeit. Welcher Schlüssel danach endet, regelt
 * api_schluessel.ts: keiner, den Pleje noch halten könnte. `annehmen()`
 * wartet hier nie: Ruft Pleje gerade zurück, während Styr bei ihm anklopft,
 * warteten sonst beide aufeinander.
 */
let reihe: Promise<unknown> = Promise.resolve();
function der_reihe_nach<T>(f: () => Promise<T>): Promise<T> {
	const dran = reihe.then(f, f);
	reihe = dran.catch(() => undefined);
	return dran;
}

/** Unter welchen Adressen ein anderer Server Styr erreichen könnte, die wahrscheinlichste zuerst. */
export function eigene_adressen(vorschlag?: string | null): string[] {
	const alle = [EIGENE_ADRESSE, vorschlag, direkte_origin_lesen()].map((a) => (a ? adresse_glatt(a) : null));
	return [...new Set(alle.filter((a): a is string => a !== null))];
}

export type Meldung = { gegenseitig: true } | { gegenseitig: false; grund: string };

/** Sagt Pleje, dass hier getrennt ist. Dass es nicht antwortet, hält nichts auf. */
const absagen = (z: Zugang) =>
	fetch(`${z.url}/api/v1/verbund/styr`, { method: 'DELETE', headers: kopf(z), redirect: 'manual', signal: AbortSignal.timeout(5000) }).catch((f) =>
		console.warn('Styr: Pleje weiß nichts vom Trennen:', grund_von(f))
	);

/**
 * Meldet Styr bei Pleje an und gibt ihm einen eigenen Schlüssel. Klappt das
 * nicht, bleibt die eine Richtung bestehen: Die Kachel geht auch so. Der
 * Schlüssel hängt an der Person, die verbunden hat: Sie hat bestimmt, wohin
 * er geht.
 */
async function bei_pleje_anmelden(z: Zugang, vorschlag: string | null, von: Herkunft): Promise<Meldung> {
	const adressen = eigene_adressen(vorschlag);
	if (!adressen.length) return { gegenseitig: false, grund: 'Styr kennt seine eigene Adresse nicht (ORIGIN oder EIGENE_ADRESSE).' };
	const { id, klartext } = await system_schluessel_anlegen('Pleje', 'haushalt', { fuer: 'pleje', ...von });
	let grund = 'Pleje erreicht Styr nicht.';
	try {
		for (const url of adressen) {
			const r = await fetch(`${z.url}/api/v1/verbund`, {
				method: 'POST',
				headers: kopf(z),
				body: JSON.stringify({ app: 'styr', url, schluessel: klartext, link: direkte_origin_lesen() }),
				redirect: 'manual',
				signal: AbortSignal.timeout(12_000)
			});
			if (r.ok) {
				const noch_da = await db
					.update(verbindung)
					.set({ gegenseitig: true })
					.where(and(eq(verbindung.app, 'pleje'), eq(verbindung.url, z.url)))
					.returning({ app: verbindung.app });
				if (!noch_da.length) {
					grund = (await pleje_lesen()) ? 'Pleje hat inzwischen eine andere Adresse.' : 'Pleje wurde inzwischen getrennt.';
					// Dort steht Styr jetzt drin, mit einem Schlüssel, der gleich endet.
					await absagen(z);
					break;
				}
				await aeltere_loeschen(id);
				return { gegenseitig: true };
			}
			const d = (await r.json().catch(() => null)) as { fehler?: string } | null;
			if (d?.fehler) grund = d.fehler;
			// 422: Unter dieser Adresse kommt Pleje nicht heran, die nächste probieren.
			if (r.status !== 422) break;
		}
	} catch (f) {
		grund = 'Pleje antwortet nicht.';
		console.warn('Styr: Anmelden bei Pleje gescheitert:', grund_von(f));
	}
	await schluessel_verwerfen(id);
	return { gegenseitig: false, grund };
}

/**
 * Aus den Einstellungen. Ohne neuen Schlüssel gilt der alte weiter, aber
 * nur für dieselbe Adresse, sonst bekäme ein vertippter Server ihn zu sehen.
 */
export const verbinden = (eingabe: { url: string; schluessel: string; vorschlag: string | null }, von: Herkunft = {}): Promise<{ info: PlejeInfo } & Meldung> =>
	der_reihe_nach(async () => {
		const alt = await pleje_lesen();
		const schluessel = eingabe.schluessel.trim() || (alt && alt.url === adresse_glatt(eingabe.url) ? alt.schluessel : '');
		const { zugang, info } = await pruefen({ url: eingabe.url, schluessel });
		const werte = { ...zugang, link: info.link, haPfad: info.ha_pfad, instanzId: info.instanz_id, gegenseitig: false };
		if (eingabe.schluessel.trim() || !alt) await sichern(werte);
		else {
			// Der alte Schlüssel: nur, wenn er noch der aktuelle ist. Vielleicht hat Pleje inzwischen einen neuen gebracht.
			await db
				.update(verbindung)
				.set({ ...werte, geaendertAm: new Date() })
				.where(and(eq(verbindung.app, 'pleje'), eq(verbindung.url, alt.url), eq(verbindung.schluessel, alt.schluessel)));
			pflege_vergessen();
		}
		return { info, ...(await bei_pleje_anmelden(zugang, eingabe.vorschlag, von)) };
	});

export type Angebot = {
	url: string;
	schluessel: string;
	link: string | null;
	/** Pleje hat sich mit einem geliehenen Schlüssel gemeldet und bekommt in der Antwort einen eigenen. */
	brauche_schluessel: boolean;
	ersetzen: boolean;
};

/**
 * `POST /api/v1/verbund`: Pleje meldet sich, mit seinem eigenen Schlüssel
 * oder einem geliehenen, wenn Home Assistant vermittelt hat. Ein dafür
 * eingetauschter endet mit dem, über den er entstanden ist: Er überlebt
 * weder dessen Widerruf noch das Entfernen der Person, der er gehört.
 */
export async function annehmen(a: Angebot, mit: SchluesselHerkunft | null = null) {
	if (a.brauche_schluessel && !mit) throw new VerbundFehler('Einen eigenen Schlüssel gibt es nur im Tausch gegen einen anderen.', 403);
	const { zugang, info } = await pruefen(a);
	const alt = await pleje_lesen();
	if (alt && alt.url !== zugang.url && alt.instanzId !== info.instanz_id && !a.ersetzen) {
		throw new VerbundFehler(`Styr ist schon mit einem anderen Pleje verbunden (${alt.url}).`, 409);
	}
	// Wurde währenddessen getrennt, gilt der Schlüssel des Absenders nicht mehr. Dann auch nicht wieder verbinden.
	if (mit && !(await schluessel_da(mit.id))) throw new VerbundFehler('Die Verbindung wurde inzwischen getrennt.', 409);
	await sichern({
		...zugang,
		link: (a.link && adresse_glatt(a.link)) || info.link,
		haPfad: info.ha_pfad,
		instanzId: info.instanz_id,
		gegenseitig: true
	});
	// Der bisherige gilt weiter, bis Pleje den neuen benutzt: Vielleicht kommt diese Antwort nie an. Tauscht Pleje
	// seinen eigenen noch einmal, erbt der neue dessen Herkunft.
	const neu = a.brauche_schluessel ? await system_schluessel_anlegen('Pleje', 'haushalt', { fuer: 'pleje', von: mit!.von, ueber: mit!.fuer ? mit!.ueber : mit!.id }) : null;
	console.log(`Styr: mit Pleje verbunden (${zugang.url}).`);
	const { app, instanz_id, version, link, ha_pfad } = await instanz_info();
	return { app, instanz_id, version, link, ha_pfad, gegenseitig: true, ...(neu ? { schluessel: neu.klartext } : {}) };
}

/**
 * Trennen, auf beiden Seiten. Kommt es mit dem Schlüssel, den Styr Pleje
 * ausgestellt hat, weiß Pleje es schon; bei jedem anderen sagt Styr ihm
 * Bescheid. Erst hier, dann dort: Fragt Pleje daraufhin zurück, ist hier
 * nichts mehr zu trennen, und es dreht sich nicht im Kreis.
 */
export async function trennen(mit: SchluesselHerkunft | null = null) {
	const v = await pleje_lesen();
	await db.delete(verbindung).where(eq(verbindung.app, 'pleje'));
	await verbund_schluessel_loeschen();
	pflege_vergessen();
	if (!v) return;
	console.log('Styr: Verbindung zu Pleje getrennt.');
	if (mit?.fuer === 'pleje' || !v.gegenseitig) return;
	await absagen(v);
	// War Pleje gerade dabei, sich neu anzumelden, steht es jetzt wieder hier drin. Drüben ist aber getrennt.
	if ((await db.delete(verbindung).where(and(eq(verbindung.app, 'pleje'), eq(verbindung.url, v.url))).returning({ app: verbindung.app })).length) {
		await verbund_schluessel_loeschen();
		pflege_vergessen();
	}
}

export type Stand =
	| { stand: 'aus' }
	| { stand: 'verbunden'; url: string; link: string | null; version: string | null; gegenseitig: boolean }
	| { stand: 'fehler'; url: string; fehler: string; gegenseitig: boolean };

/** Für die Einstellungen: Adresse und Stand, nie der Schlüssel. */
export async function pleje_stand(): Promise<Stand> {
	const v = await pleje_lesen();
	if (!v) return { stand: 'aus' };
	const r = await nachfragen(v);
	if ('fehler' in r) return { stand: 'fehler', url: v.url, fehler: r.fehler, gegenseitig: v.gegenseitig };
	// Zieht Pleje um (eigene Adresse, App in Home Assistant), stimmt der Link auf „Heute“ wieder.
	if (r.info.ha_pfad !== v.haPfad || (r.info.link && r.info.link !== v.link)) {
		await db.update(verbindung).set({ haPfad: r.info.ha_pfad, link: r.info.link ?? v.link }).where(eq(verbindung.app, 'pleje'));
	}
	return { stand: 'verbunden', url: v.url, link: r.info.link ?? v.link, version: r.info.version, gegenseitig: v.gegenseitig };
}
