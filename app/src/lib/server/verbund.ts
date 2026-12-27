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
import { and, eq, type SQL } from 'drizzle-orm';
import { EIGENE_ADRESSE } from '$app/env/private';
import { db } from './db';
import { verbindung, type Verbindung } from './db/schema';
import { aeltere_loeschen, schluessel_da, schluessel_verwerfen, system_schluessel_anlegen, verbund_schluessel_loeschen, verbund_sperren, type Herkunft, type SchluesselHerkunft, type Tx } from './api_schluessel';
import { Fachfehler } from './fehler';
import { instanz_info } from './haushalt';
import { direkte_origin_lesen } from './ingress';
import type { Einlass, Welche } from './klopfen';
import { kurz_lesen, kurzer_satz } from './kurz';
import { alle_stroeme_schliessen } from './live';
import { grund as grund_von } from './log';
import { pflege_vergessen, pleje_lesen } from './pflege';
import { adresse_glatt, pleje_deuten, type PlejeInfo } from '#lib/verbund';

/** Mit einem Satz für die Oberfläche oder die Schnittstelle. */
export class VerbundFehler extends Fachfehler {}

export type Zugang = { url: string; schluessel: string };
export const kopf = (z: Zugang) => ({ Authorization: `Bearer ${z.schluessel}`, 'Content-Type': 'application/json' });

/** Umleitungen folgt Styr nicht, der Schlüssel bleibt beim Ziel. */
async function nachfragen(z: Zugang) {
	try {
		const r = await fetch(`${z.url}/api/v1/info`, { headers: kopf(z), redirect: 'manual', signal: AbortSignal.timeout(5000) });
		return pleje_deuten(r.status, await kurz_lesen(r).catch(() => null));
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

async function sichern(werte: Omit<typeof verbindung.$inferInsert, 'app' | 'geaendertAm'>, tx: Tx) {
	const neu = { ...werte, geaendertAm: new Date() };
	await tx.insert(verbindung).values({ app: 'pleje', ...neu }).onConflictDoUpdate({ target: verbindung.app, set: neu });
}

/** Ändert die Verbindung und die Schlüssel dazu: ganz oder gar nicht, und nie zwei zugleich (api_schluessel.ts › verbund_sperren). */
async function in_einem_zug<T>(f: (tx: Tx) => Promise<T>): Promise<T> {
	const r = await db.transaction(async (tx) => {
		await verbund_sperren(tx);
		return f(tx);
	});
	pflege_vergessen();
	return r;
}

/**
 * Nur eins zur Zeit. Welcher Schlüssel danach endet, regelt
 * api_schluessel.ts: keiner, den Pleje noch halten könnte. `annehmen()`
 * wartet hier nie: Ruft Pleje gerade zurück, während Styr bei ihm anklopft,
 * warteten sonst beide aufeinander.
 */
let reihe: Promise<unknown> = Promise.resolve();
/** Was gerade trennt. Trennen wartet auf nichts in der Reihe, aber die Reihe auf das Trennen. */
let trennt: Promise<unknown> = Promise.resolve();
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

const PLEJE = eq(verbindung.app, 'pleje');

/** Verbindung und Schlüssel weg, wenn sie das bei gehaltener Sperre noch dürfen. Gibt zurück, was dastand: Vorher nachzusehen genügt nicht. */
async function wegnehmen(darf: (tx: Tx) => Promise<boolean>): Promise<Verbindung | null> {
	const r = await in_einem_zug(async (tx) => {
		if (!(await darf(tx))) return null;
		const [alt] = await tx.delete(verbindung).where(PLEJE).returning();
		return { alt, schluessel: await verbund_schluessel_loeschen(tx) };
	});
	if (r?.schluessel) alle_stroeme_schliessen();
	return r?.alt ?? null;
}

/**
 * Sagt Pleje, dass hier getrennt ist. Dass es nicht antwortet, hält nichts auf.
 * Hatte es sich im selben Moment neu angemeldet, nimmt das Trennen dort auch
 * diese Verbindung mit. Dann gilt sein Schlüssel hier nicht mehr, und sie endet
 * auch hier.
 */
async function absagen(z: Zugang) {
	await fetch(`${z.url}/api/v1/verbund/styr`, { method: 'DELETE', headers: kopf(z), redirect: 'manual', signal: AbortSignal.timeout(5000) }).catch((f) =>
		console.warn('Styr: Pleje weiß nichts vom Trennen:', grund_von(f))
	);
	const da = await pleje_lesen();
	if (da?.url !== z.url || !('fehler' in (await nachfragen(da)))) return;
	await wegnehmen(async (tx) => (await pleje_lesen(tx))?.schluessel === da.schluessel);
}

/**
 * Meldet Styr bei Pleje an und gibt ihm einen eigenen Schlüssel. Klappt das
 * nicht, bleibt die eine Richtung bestehen: Die Kachel geht auch so. Der
 * Schlüssel hängt an der Person, die verbunden hat: Sie hat bestimmt, wohin
 * er geht. `adressen`: unter welchen Pleje Styr erreichen könnte, die erste, mit
 * der es geht, gilt. `geliehen`: Den in `z` tauscht Pleje gegen einen eigenen für Styr.
 */
async function bei_pleje_anmelden(z: Zugang, adressen: string[], von: Herkunft, geliehen = false): Promise<Meldung> {
	if (!adressen.length) return { gegenseitig: false, grund: 'Styr kennt seine eigene Adresse nicht (ORIGIN oder EIGENE_ADRESSE).' };
	const { id, klartext } = await system_schluessel_anlegen('Pleje', 'haushalt', { fuer: 'pleje', ...von });
	const seit = new Date();
	let grund = 'Pleje erreicht Styr nicht.';
	try {
		for (const url of adressen) {
			const r = await fetch(`${z.url}/api/v1/verbund`, {
				method: 'POST',
				headers: kopf(z),
				body: JSON.stringify({ app: 'styr', url, schluessel: klartext, link: direkte_origin_lesen(), ...(geliehen ? { brauche_schluessel: true } : {}) }),
				redirect: 'manual',
				signal: AbortSignal.timeout(12_000)
			});
			if (r.ok) {
				const eigener = geliehen && (await kurz_lesen(r).catch(() => null))?.schluessel;
				// Der vom Klopfen endet gleich. Ohne einen eigenen aus der Antwort ist es nichts geworden.
				if (geliehen && typeof eigener !== 'string') {
					grund = 'Pleje antwortet nicht.';
					break;
				}
				const meiner = typeof eigener === 'string' ? eigener : z.schluessel;
				const fertig = await abschliessen(z, meiner, id);
				// Erst wenn Pleje vom Trennen weiß, steht fest, was davon übrig ist.
				if (!fertig) await trennt;
				const jetzt = await pleje_lesen();
				if (jetzt?.url !== z.url) {
					grund = jetzt ? 'Pleje hat inzwischen eine andere Adresse.' : 'Pleje wurde inzwischen getrennt.';
					// Dort steht Styr jetzt drin, mit einem Schlüssel, der nicht gilt.
					await absagen({ url: z.url, schluessel: meiner });
					break;
				}
				if (!fertig && jetzt.geaendertAm <= seit) {
					grund = 'Der Schlüssel dafür wurde widerrufen. Bitte neu verbinden.';
					break;
				}
				// Steht ein anderer Schlüssel da, hat sich Pleje währenddessen selbst gemeldet. Meist gilt er; wenn nicht, der, mit dem es eben ging.
				const gilt = jetzt.schluessel === meiner || !('fehler' in (await nachfragen(jetzt)));
				const schluessel = gilt ? jetzt.schluessel : meiner;
				if (!gilt || !fertig) {
					await db.update(verbindung).set({ schluessel, gegenseitig: fertig }).where(and(PLEJE, eq(verbindung.url, z.url), eq(verbindung.schluessel, jetzt.schluessel)));
				}
				if (fertig) return { gegenseitig: true };
				// Getrennt und schon wieder verbunden: Pleje hält einen Schlüssel, den es nicht mehr gibt. Also noch einmal.
				return bei_pleje_anmelden({ url: z.url, schluessel }, adressen, von);
			}
			grund = kurzer_satz(await kurz_lesen(r).catch(() => null)) ?? grund;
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

/** Pleje hat zugesagt. Gibt es den mitgegebenen Schlüssel `id` nicht mehr, hat hier inzwischen jemand getrennt oder widerrufen. */
async function abschliessen(z: Zugang, meiner: string, id: string): Promise<boolean> {
	const abgeloest = await in_einem_zug(async (tx) => {
		if (!(await schluessel_da(id, tx))) return null;
		const setzen = (werte: Partial<Verbindung>, wo?: SQL) => tx.update(verbindung).set(werte).where(and(PLEJE, eq(verbindung.url, z.url), wo)).returning({ app: verbindung.app });
		// Hat Pleje sich währenddessen selbst gemeldet, bleibt sein neuer Schlüssel stehen.
		if (!(await setzen({ gegenseitig: true, schluessel: meiner }, eq(verbindung.schluessel, z.schluessel))).length && !(await setzen({ gegenseitig: true })).length) return null;
		return aeltere_loeschen(id, tx);
	});
	if (abgeloest) alle_stroeme_schliessen();
	return abgeloest !== null;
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
		await in_einem_zug(async (tx) => {
			if (eingabe.schluessel.trim() || !alt) return sichern(werte, tx);
			// Der alte Schlüssel: nur, wenn er noch der aktuelle ist. Vielleicht hat Pleje inzwischen einen neuen gebracht.
			await tx
				.update(verbindung)
				.set({ ...werte, geaendertAm: new Date() })
				.where(and(PLEJE, eq(verbindung.url, alt.url), eq(verbindung.schluessel, alt.schluessel)));
		});
		return { info, ...(await bei_pleje_anmelden(zugang, eigene_adressen(eingabe.vorschlag), von)) };
	});

/**
 * Hier hat jemand „Erlauben“ getippt (klopfen.ts). Der Schlüssel vom Klopfen taugt nur zum Verbinden, also ist es wie mit einem
 * geliehenen: Styr meldet sich damit an und bekommt dafür einen eigenen. Geht das nicht, steht danach wieder da, was vorher dastand.
 *
 * Kam Pleje inzwischen auf einem anderen Weg herein, geht es mit dem weiter: Beide tippten zugleich, oder Home Assistant hat vermittelt.
 * Fertig ist es damit nicht immer, vielleicht hält es gerade den Schlüssel, der hier eben endete.
 */
export const einlassen = ({ eigene, davor, ...z }: Einlass, von: Herkunft): Promise<Meldung> =>
	der_reihe_nach(async (): Promise<Meldung> => {
		const { alt, frei } = await in_einem_zug(async (tx) => {
			const alt = await pleje_lesen(tx);
			const frei = !alt || alt.schluessel === davor;
			if (frei) await sichern({ ...z, link: z.link && adresse_glatt(z.link), haPfad: null, gegenseitig: false }, tx);
			return { alt, frei };
		});
		if (!frei && alt?.gegenseitig && alt.url === z.url) return { gegenseitig: true };
		const m: Meldung = frei ? await bei_pleje_anmelden(z, [eigene], von, true) : { gegenseitig: false, grund: 'Pleje wurde inzwischen anders verbunden.' };
		if (m.gegenseitig) return m;
		const noch_da = and(PLEJE, eq(verbindung.url, z.url), eq(verbindung.schluessel, z.schluessel));
		if (frei) await in_einem_zug((tx) => (alt ? tx.update(verbindung).set(alt).where(noch_da) : tx.delete(verbindung).where(noch_da)));
		const da = await pleje_lesen();
		if (da?.url !== z.url || da.schluessel === davor) return m;
		const n = await bei_pleje_anmelden(da, [eigene], von);
		if (!n.gegenseitig) await trennen(null, da);
		return n;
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
	const neu = await in_einem_zug(async (tx) => {
		const alt = await pleje_lesen(tx);
		if (alt && alt.url !== zugang.url && alt.instanzId !== info.instanz_id && !a.ersetzen) {
			throw new VerbundFehler(`Styr ist schon mit einem anderen Pleje verbunden (${alt.url}).`, 409);
		}
		// Wurde währenddessen getrennt, gilt der Schlüssel des Absenders nicht mehr. Dann auch nicht wieder verbinden.
		if (mit && !(await schluessel_da(mit.id, tx))) throw new VerbundFehler('Die Verbindung wurde inzwischen getrennt.', 409);
		await sichern({ ...zugang, link: (a.link && adresse_glatt(a.link)) || info.link, haPfad: info.ha_pfad, instanzId: info.instanz_id, gegenseitig: true }, tx);
		// Der bisherige gilt weiter, bis Pleje den neuen benutzt: Vielleicht kommt diese Antwort nie an. Tauscht Pleje
		// seinen eigenen noch einmal, erbt der neue dessen Herkunft.
		return a.brauche_schluessel ? system_schluessel_anlegen('Pleje', 'haushalt', { fuer: 'pleje', von: mit!.von, ueber: mit!.fuer ? mit!.ueber : mit!.id }, tx) : null;
	});
	console.log(`Styr: mit Pleje verbunden (${zugang.url}).`);
	const { app, instanz_id, version, link, ha_pfad } = await instanz_info();
	return { app, instanz_id, version, link, ha_pfad, gegenseitig: true, ...(neu ? { schluessel: neu.klartext } : {}) };
}

/**
 * Trennen, auf beiden Seiten. Kommt es mit dem Schlüssel, den Styr Pleje
 * ausgestellt hat, weiß Pleje es schon. Sonst erfährt es Pleje immer: Ob es
 * Styr kennt, ist mitten in einer Anmeldung nicht sicher. Erst hier, dann dort:
 * Fragt Pleje daraufhin zurück, ist hier nichts mehr zu trennen, und es dreht
 * sich nicht im Kreis. `nur`: Es geht um die Verbindung zu dieser Adresse, mit
 * `schluessel` um genau diese. Steht inzwischen eine andere da, bleibt sie.
 */
export function trennen(mit: SchluesselHerkunft | null = null, nur?: Welche): Promise<void> {
	const lauf = loesen(mit, nur);
	// Wer sich danach neu anmeldet, wartet, bis Pleje davon weiß. Sonst träfe es dort die neue Verbindung.
	reihe = Promise.allSettled([reihe, lauf]);
	trennt = Promise.allSettled([trennt, lauf]);
	return lauf;
}

async function loesen(mit: SchluesselHerkunft | null, nur?: Welche) {
	const von_dort = mit?.fuer === 'pleje';
	// Ist der Schlüssel schon abgelöst, galt das Trennen der Verbindung davor.
	const alt = await wegnehmen(async (tx) => {
		if (von_dort && !(await schluessel_da(mit.id, tx))) return false;
		const da = nur && (await pleje_lesen(tx));
		return !nur || (da?.url === nur.url && (!nur.schluessel || da.schluessel === nur.schluessel));
	});
	if (!alt) return;
	console.log('Styr: Verbindung zu Pleje getrennt.');
	if (!von_dort) await absagen(alt);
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
		await db.update(verbindung).set({ haPfad: r.info.ha_pfad, link: r.info.link ?? v.link }).where(PLEJE);
	}
	return { stand: 'verbunden', url: v.url, link: r.info.link ?? v.link, version: r.info.version, gegenseitig: v.gegenseitig };
}
