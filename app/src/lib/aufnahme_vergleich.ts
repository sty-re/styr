/**
 * Nachgekocht und dabei aufgenommen (2026-12-23): Was war anders als im
 * Rezept, und was davon soll ins Rezept? Rein.
 *
 * Anders ist, was sich gegenüber der **Vorlage** geändert hat, der Kopie
 * vom Beginn, mit ihren Mengen und Einheiten: Danach wurde gekocht. Das
 * gilt auch für alles, was jemand am Entwurf im Editor änderte. Jede
 * Abweichung ist eine Zeile, die man wählt. Ohne Zeile geht nichts ins
 * Rezept, und nichts fällt still weg.
 *
 * Übernommen wird in das Rezept, wie es **jetzt** ist: Hat es inzwischen
 * jemand geändert, bleibt stehen, was nicht gewählt ist. Steht eine
 * Abweichung dort schon, hat sie keine Zeile. Ist dort weg, woran sie
 * hängt, kommt es als neuer Eintrag zurück, wenn jemand sie wählt.
 */
import { gramm, menge_im_satz, schritt_leer, type Aufnahme, type Aufnahmelage } from './aufnahme';
import { falten } from './eingabe';
import { geaendertes_bestaetigen } from './fraglich';
import { menge_glaetten, zeit_glaetten } from './glaetten';
import { gleiche_einheit, menge_zeigen } from './menge';
import { gleich } from './rezept_abgleich';
import { schritt_entfernen, warten_auf, warten_setzen } from './rezept_bearbeiten';
import { menge_umrechnen, satz_umrechnen, satz_zurueckrechnen, zutat_umrechnen } from './portionen';
import { alle_zutaten, hat_kreis, nur_vorhandenes, vorgaenger, type Rezeptdokument, type Rezeptschritt, type Zutatzeile } from './rezept_dokument';
import { dauer_text } from './schritt_details';
import { neue_id } from './uuid';
import { ablauf_ableiten, verb_des_satzes } from './verben';

/** Die Kopie, wie sie zu Beginn war, mit den Ids der Aufnahme. `faktor`: Portionen der Aufnahme je Portion des Rezepts. */
export type Vorlage = { faktor: number; dokument: Rezeptdokument };

export type Abweichung = {
	/** Art und Id des Eintrags in der Aufnahme. */
	id: string;
	art: 'menge' | 'zeit' | 'name' | 'text' | 'foto' | 'zutat_neu' | 'zutat_weg' | 'schritt_neu' | 'schritt_weg' | 'angabe' | 'ablauf';
	/** Der Schritt, zu dem es gehört. */
	schritt: string;
	name: string;
	/** Im Rezept und beim Kochen. Leer: gibt es dort nicht. */
	alt: string;
	neu: string;
};

/**
 * Woran man erkennt, dass sich zwischen Zeigen und Übernehmen nichts
 * geändert hat: die Versionen von Rezept und Kopie und die Zeilen selbst.
 */
export function vergleich_stand(original_version: number, version: number, zeilen: readonly Abweichung[]): string {
	let [a, b] = [0x811c9dc5, 0x1000193];
	for (const c of JSON.stringify(zeilen)) {
		a = Math.imul(a ^ c.codePointAt(0)!, 0x01000193);
		b = Math.imul(b ^ a, 0x5bd1e995) + 1;
	}
	return `${original_version}.${version}.${[a, b].map((x) => (x >>> 0).toString(36)).join('')}`;
}

const satz = (s: Rezeptschritt | undefined) => (s?.text ?? '').replace(/\.$/, '') || 'Ohne Schritt';

/** Was hineinkam, geglättet und in der Einheit des Rezepts. null: dieselbe Menge, ein paar Gramm daneben zählen nicht. */
function andere_menge(gemessen: number | null, soll: number | null, einheit: string | null): number | null {
	if (gemessen === null || soll === null) return null;
	const soll_g = gramm(soll, einheit);
	if (soll_g === null) return gemessen === soll ? null : gemessen;
	const ist = menge_glaetten(gemessen);
	if (Math.abs(ist - soll_g) <= soll_g * 0.05) return null;
	return gleiche_einheit(einheit, 'kg') ? ist / 1000 : ist;
}

/** Wie lange es dauerte, geglättet. null: so lange wie im Rezept, oder zu kurz. */
function andere_zeit(gemessen_s: number | null, soll: number | null): number | null {
	const zeit = zeit_glaetten(gemessen_s ?? 0);
	if (zeit === null || zeit < 60) return null;
	return soll === null || Math.abs(zeit - soll) > Math.max(60, soll * 0.1) ? zeit : null;
}

const zutat_im = (x: Rezeptdokument, id: string | undefined) => alle_zutaten(x).find((z) => z.id === id);
const schritt_im = (x: Rezeptdokument, id: string | undefined) => x.schritte.find((s) => s.id === id);
/** Zusammengeführte Lebensmittel heißen anders und sind doch dasselbe. */
const gleiche_zutat = (a: Zutatzeile, b: Zutatzeile) =>
	a.lebensmittelId && b.lebensmittelId ? a.lebensmittelId === b.lebensmittelId : falten(a.name) === falten(b.name);

/** Die Zutat mit der Menge, die wirklich hineinkam. Steht im Editor inzwischen eine andere als zu Beginn, gilt die und nicht das Gewogene. */
function zutat_gekocht(z: Zutatzeile, v: Zutatzeile | undefined): Zutatzeile {
	if (!v) return z.gemessen !== null && z.gemessen === z.menge && gleiche_einheit(z.einheit, 'g') ? { ...z, menge: menge_glaetten(z.gemessen) } : z;
	if (z.menge !== v.menge || z.einheit !== v.einheit) return z;
	return { ...z, menge: andere_menge(z.gemessen, v.menge, v.einheit) ?? z.menge };
}
/** Wie lange der Schritt dauerte. Was jemand eingetragen hat, geht der Uhr vor. */
function zeit_gekocht(s: Rezeptschritt, v: Rezeptschritt | undefined, von_hand: readonly string[]): number | null {
	if (von_hand.includes(s.id) || (v ? s.dauer_s !== v.dauer_s : s.dauer_s !== null)) return s.dauer_s;
	return v ? (andere_zeit(s.dauer_gemessen_s, v.dauer_s) ?? s.dauer_s) : zeit_glaetten(s.dauer_gemessen_s ?? 0);
}

/** Das nachgekochte Rezept für sich, als Variante: mit dem, was wirklich hineinkam. */
export function gemessenes_einsetzen(d: Rezeptdokument, vorlage: Rezeptdokument, { von_hand = [] }: Pick<Aufnahmelage, 'von_hand'> = {}): Rezeptdokument {
	const zutat = (z: Zutatzeile) => zutat_gekocht(z, zutat_im(vorlage, z.id));
	return {
		...d,
		zutaten: d.zutaten.map(zutat),
		schritte: d.schritte.map((s) => ({ ...s, dauer_s: zeit_gekocht(s, schritt_im(vorlage, s.id), von_hand), zutaten: s.zutaten.map(zutat) }))
	};
}

/** In dieser Reihenfolge wird übernommen: Erst steht die Ordnung, zuletzt geht, was wegsoll. */
const RANG = { ordnung: 0, werte: 1, schritt_neu: 2, zutaten: 3, weg: 4, folge: 5 } as const;
type Stelle = { a: Abweichung; rang: number; tun: (r: Rezeptdokument) => void };

const hitze_text = (s: Pick<Rezeptschritt, 'grad' | 'hitze'>) => [s.grad === null ? '' : `${s.grad} °C`, s.hitze].filter(Boolean).join(', ');
const ablauf_text = (s: Pick<Rezeptschritt, 'platz' | 'laeuft_allein'>) =>
	[s.platz && s.platz.charAt(0).toLocaleUpperCase('de') + s.platz.slice(1), s.laeuft_allein ? 'läuft allein' : ''].filter(Boolean).join(', ') || 'von Hand';
const menge_text = (z: Zutatzeile, ohne: string) => menge_im_satz(z) || ohne;
const ja_nein = (x: boolean) => (x ? 'ja' : 'nein');

/** Die Felder, die in `jetzt` anders sind als in `davor`. */
function anderes<T extends object, K extends keyof T>(jetzt: T, davor: T, felder: readonly K[]): Partial<T> {
	return Object.fromEntries(felder.filter((f) => !gleich(jetzt[f], davor[f])).map((f) => [f, jetzt[f]])) as unknown as Partial<T>;
}

/** Stellt, was in `folge` steht, in diese Reihenfolge. Alles andere bleibt, wo es ist. */
function umstellen<T extends { id: string }>(liste: T[], folge: readonly string[]): T[] {
	const da = folge.flatMap((id) => liste.find((x) => x.id === id) ?? []);
	const ids = new Set(da.map((x) => x.id));
	return liste.map((x) => (ids.has(x.id) ? da.shift()! : x));
}

/**
 * Worauf ein Schritt wartet, nur unter denen, die `zu` kennt: Was dazwischen
 * liegt, steht für das, worauf es selbst wartet. Wer auf Nudeln wartet und
 * auf das Wasser davor, wartet nur auf die Nudeln.
 */
function wartezeiten(d: Rezeptdokument, zu: (id: string) => string | undefined): Map<string, string[]> {
	const vor = new Map(warten_auf(d.schritte).map((v, i) => [d.schritte[i].id, v]));
	const auf = (id: string, gesehen: Set<string>): string[] =>
		(vor.get(id) ?? []).flatMap((x) => {
			const r = zu(x);
			if (r) return [r];
			if (gesehen.has(x)) return [];
			gesehen.add(x);
			return auf(x, gesehen);
		});
	const alle = new Map(d.schritte.flatMap((s) => (zu(s.id) ? [[zu(s.id)!, [...new Set(auf(s.id, new Set()))]] as const] : [])));
	return new Map([...alle].map(([id, w]) => [id, ohne_umwege(w, alle).sort()]));
}
/** Ohne die, auf die schon ein anderer in `w` wartet. */
function ohne_umwege(w: readonly string[], alle: ReadonlyMap<string, readonly string[]>): string[] {
	const davor = (id: string, gesehen = new Set<string>()): Set<string> => {
		for (const x of alle.get(id) ?? []) if (!gesehen.has(x)) davor(x, gesehen.add(x));
		return gesehen;
	};
	return w.filter((x) => !w.some((y) => y !== x && davor(y).has(x)));
}

/** `neue_eintraege` füllt sich: Id in der Aufnahme → die, unter der derselbe Eintrag neu ins Rezept kommt. */
function stellen(
	original: Rezeptdokument,
	{ dokument: d, lage }: Aufnahme,
	{ faktor, dokument: von }: Vorlage,
	fotos: ReadonlyMap<string, string>,
	neue_eintraege = new Map<string, string>()
): Stelle[] {
	const aus: Stelle[] = [];
	const { herkunft, von_hand = [] } = lage;
	/** Der Eintrag im Rezept, von dem dieser hier die Kopie ist. */
	const alte_zutat = (id: string) => (herkunft[id] ? zutat_im(original, herkunft[id]) : undefined);
	const alter_schritt = (id: string) => (herkunft[id] ? schritt_im(original, herkunft[id]) : undefined);
	/** Zutat → Schritt, null: ohne Schritt. */
	const orte = (x: Rezeptdokument) => new Map([...x.schritte.flatMap((s) => s.zutaten.map((z) => [z.id, s.id] as const)), ...x.zutaten.map((z) => [z.id, null] as const)]);
	const [ort_jetzt, ort_davor] = [orte(d), orte(von)];
	const verschoben = (z: Zutatzeile) => ort_davor.has(z.id) && ort_davor.get(z.id) !== ort_jetzt.get(z.id);

	const zeile = (id: string, art: Abweichung['art'], schritt: string, name: string, alt: string, neu: string, tun: Stelle['tun'], rang: number = RANG.werte): Stelle => ({
		a: { id, art, schritt, name, alt, neu },
		rang,
		tun
	});
	const zurueck = (z: Zutatzeile): Zutatzeile => zutat_umrechnen(z, 1 / faktor);
	const satz_zurueck = (s: Rezeptschritt, x: Rezeptdokument) => satz_umrechnen(s, 1 / faktor, alle_zutaten(x));
	/** Eine Zutat aus der Aufnahme, wie sie ins Rezept kommt: geglättet und auf seine Portionen. */
	const fuers_rezept = (z: Zutatzeile): Zutatzeile => {
		const id = neue_id();
		neue_eintraege.set(z.id, id);
		return { ...zurueck(zutat_gekocht(z, zutat_im(von, z.id))), id, gemessen: null };
	};
	const foto_fuers_rezept = (id: string | null, sonst: string | null = null) => id && (fotos.get(id) ?? herkunft[id] ?? sonst);
	const foto_text = (id: string | null, wort: string) => (id ? wort : '');

	/* --- Zutaten ------------------------------------------------------- */

	/** `o` null: Im Rezept steht sie nicht mehr. Dann zählt nur, ob es überhaupt eine Zeile gibt. */
	function zutat_zeilen(z: Zutatzeile, v: Zutatzeile, o: Zutatzeile | null, wo: string): Stelle[] {
		const alt = o ?? { ...zurueck(v), id: '' };
		const setzen = (teil: Partial<Zutatzeile>) => (r: Rezeptdokument) => void Object.assign(zutat_im(r, alt.id) ?? {}, teil);
		const neue: Stelle[] = [];
		if (!gleiche_zutat(z, v) && !gleiche_zutat(z, alt))
			neue.push(zeile(`name:${z.id}`, 'name', wo, 'Zutat', alt.name, z.name, setzen({ name: z.name, lebensmittelId: z.lebensmittelId })));
		const g = zutat_gekocht(z, v);
		if (g.menge !== v.menge || g.einheit !== v.einheit) {
			const menge = g.menge !== null && v.skaliert ? menge_umrechnen(g.menge, g.einheit, 1 / faktor) : g.menge;
			if (menge !== alt.menge || g.einheit !== alt.einheit)
				neue.push(zeile(`menge:${z.id}`, 'menge', wo, z.name, menge_text(zutat_umrechnen(alt, faktor), 'ohne Menge'), menge_text(g, 'ohne Menge'), setzen({ menge, einheit: g.einheit })));
		}
		if (z.ersatz !== v.ersatz && z.ersatz !== alt.ersatz) neue.push(zeile(`ersatz:${z.id}`, 'angabe', wo, `Ersatz für ${z.name}`, alt.ersatz ?? '', z.ersatz ?? '', setzen({ ersatz: z.ersatz })));
		if (z.skaliert !== v.skaliert && z.skaliert !== alt.skaliert)
			neue.push(zeile(`skaliert:${z.id}`, 'angabe', wo, `${z.name} mit Portionen umrechnen`, ja_nein(alt.skaliert), ja_nein(z.skaliert), setzen({ skaliert: z.skaliert })));
		return neue;
	}

	/** `ziel`: der Schritt im Rezept, null ohne Schritt. undefined: Den gibt es dort nicht, oder er kommt mit einer eigenen Zeile samt seinen Zutaten. */
	function zutaten_vergleichen(zutaten: Zutatzeile[], s: Rezeptschritt | undefined, ziel: string | null | undefined) {
		const wo = satz(s);
		const liste = (r: Rezeptdokument) => (ziel ? schritt_im(r, ziel)?.zutaten : undefined) ?? r.zutaten;
		for (const z of zutaten) {
			const [v, o] = [zutat_im(von, z.id), alte_zutat(z.id)];
			if (v && o) {
				aus.push(...zutat_zeilen(z, v, o, wo));
				if (ziel === undefined || !verschoben(z)) continue;
				const da = original.schritte.find((x) => x.zutaten.includes(o));
				if ((da?.id ?? null) === ziel) continue;
				aus.push(zeile(`ort:${z.id}`, 'angabe', wo, `${z.name} im Schritt`, satz(da), wo, (r) => liste(r).push(...herausnehmen(r, o.id)), RANG.zutaten));
			} else if (ziel !== undefined && (!v || zutat_zeilen(z, v, null, wo).length > 0 || verschoben(z))) {
				const neu = fuers_rezept(z);
				aus.push(zeile(`zutat_neu:${z.id}`, 'zutat_neu', wo, z.name, '', menge_text(zutat_umrechnen(neu, faktor), 'dabei'), (r) => void liste(r).push(neu), RANG.zutaten));
			}
		}
		if (ziel === undefined) return;
		// Die Reihenfolge derer, die schon immer hier standen.
		const zuvor = s ? (schritt_im(von, s.id)?.zutaten ?? []) : von.zutaten;
		const immer = (l: Zutatzeile[]) => l.filter((z) => zutaten.some((x) => x.id === z.id) && zuvor.some((x) => x.id === z.id)).flatMap((z) => alte_zutat(z.id)?.id ?? []);
		const folge = immer(zutaten);
		const da = liste(original).filter((z) => folge.includes(z.id)).map((z) => z.id);
		if (gleich(folge, immer(zuvor)) || gleich(folge.filter((id) => da.includes(id)), da)) return;
		aus.push(
			zeile(`folge:${s?.id ?? 'ohne'}`, 'ablauf', wo, 'Reihenfolge der Zutaten', 'alte', 'neue', (r) => {
				const l = liste(r);
				l.splice(0, l.length, ...umstellen(l, folge));
			}, RANG.folge)
		);
	}

	/* --- Schritte ------------------------------------------------------ */

	function schritt_zeilen(s: Rezeptschritt, v: Rezeptschritt, o: Rezeptschritt | null): Stelle[] {
		const alt = o ?? { ...v, id: '', text: satz_zurueck(v, von), unterrezept: v.unterrezept && { ...v.unterrezept, faktor: v.unterrezept.faktor / faktor } };
		const wo = satz(s);
		const setzen = (teil: Partial<Rezeptschritt>) => (r: Rezeptdokument) => void Object.assign(schritt_im(r, alt.id) ?? {}, teil);
		const neue: Stelle[] = [];
		/** Nur, was im Rezept nicht schon so steht. */
		const angabe = (id: string, name: string, teil: Partial<Rezeptschritt>, text: (x: Rezeptschritt) => string, art: Abweichung['art'] = 'angabe') => {
			const neu = { ...alt, ...teil };
			if (!gleich(neu, alt)) neue.push(zeile(`${id}:${s.id}`, art, wo, name, text(alt), text(neu), setzen(teil)));
		};
		angabe('ueberschrift', 'Überschrift', anderes(s, v, ['abschnitt']), (x) => x.abschnitt ?? '');
		// Mit einem anderen Satz kommt, was daraus folgt: Backen gehört in den Ofen und läuft allein.
		const ablauf = anderes(s, v, ['platz', 'laeuft_allein']);
		const folgt = [verb_des_satzes(s.text, s.zutaten.map((z) => z.name)), ablauf_ableiten(s.text, s)].some((x) => x && x.platz === s.platz && x.laeuft_allein === s.laeuft_allein);
		const mit_satz = s.text !== v.text && folgt;
		// Steht im Rezept noch der Satz, aus dem der gekochte entstand, bleibt davon, was niemand angefasst hat.
		const satz_neu = o && satz_umrechnen(o, faktor, alle_zutaten(original)) === v.text ? satz_zurueckrechnen(s, 1 / faktor, alle_zutaten(d), v.text, o.text) : satz_zurueck(s, d);
		if (s.text !== v.text) angabe('text', 'Text', { text: satz_neu, ...(mit_satz ? ablauf : {}) }, (x) => x.text, 'text');
		if (!mit_satz) angabe('ablauf', 'Ablauf', ablauf, ablauf_text);
		angabe('hitze', 'Hitze', anderes(s, v, ['grad', 'hitze']), hitze_text);
		if (!gleich(s.unterrezept, v.unterrezept)) {
			const teil = { unterrezept: s.unterrezept && { ...s.unterrezept, faktor: anteil(s.unterrezept.faktor / faktor) } };
			const dasselbe = s.unterrezept && s.unterrezept.id === alt.unterrezept?.id;
			angabe('unterrezept', dasselbe ? 'Anteil vom Rezept darin' : 'Rezept darin', teil, (x) =>
				!x.unterrezept ? '' : dasselbe ? menge_zeigen(anteil(x.unterrezept.faktor * faktor), null) : x.unterrezept.id === alt.unterrezept?.id ? 'altes' : 'neues'
			);
		}
		const zeit = zeit_gekocht(s, v, von_hand);
		if (zeit !== v.dauer_s) angabe('zeit', 'Zeit', { dauer_s: zeit }, (x) => (x.dauer_s === null ? '' : dauer_text(x.dauer_s)), 'zeit');
		if (s.bildId !== v.bildId && foto_fuers_rezept(s.bildId, 'neu') !== alt.bildId)
			neue.push(zeile(`foto:${s.id}`, 'foto', wo, 'Foto', foto_text(alt.bildId, 'altes'), foto_text(s.bildId, 'neues'), setzen({ bildId: foto_fuers_rezept(s.bildId, alt.bildId) })));
		return neue;
	}

	/** Schritte, die mit einer eigenen Zeile ins Rezept kommen → ihre Id dort. */
	const neue_ids = new Map<string, string>();
	const im_rezept = (id: string) => alter_schritt(id)?.id ?? neue_ids.get(id);
	for (const s of d.schritte) {
		const v = schritt_im(von, s.id);
		if (!v && schritt_leer(s)) continue;
		if (v && alter_schritt(s.id)) continue;
		// Im Rezept inzwischen gelöscht. Wurde er gekocht wie beschrieben, bleibt er es.
		const anders =
			!v ||
			schritt_zeilen(s, v, null).length > 0 ||
			s.zutaten.some((z) => {
				const vz = zutat_im(von, z.id);
				return !vz || verschoben(z) || (!alte_zutat(z.id) && zutat_zeilen(z, vz, null, '').length > 0);
			});
		if (!anders) continue;
		neue_ids.set(s.id, neue_id());
		neue_eintraege.set(s.id, neue_ids.get(s.id)!);
	}

	function neuer_schritt(s: Rezeptschritt, id: string, davor: readonly string[]): Stelle {
		const v = schritt_im(von, s.id);
		const neu: Rezeptschritt = {
			...s,
			id,
			text: satz_zurueck(s, d),
			nach: null,
			dauer_s: zeit_gekocht(s, v, von_hand),
			dauer_gemessen_s: null,
			bildId: foto_fuers_rezept(s.bildId),
			unterrezept: s.unterrezept && { ...s.unterrezept, faktor: anteil(s.unterrezept.faktor / faktor) },
			zutaten: []
		};
		// Was schon im Rezept steht, zieht mit um. Lag es dort woanders als hier zu Beginn, bleibt es dort.
		const zutaten = s.zutaten.flatMap((z) => {
			const o = alte_zutat(z.id);
			return o ? (verschoben(z) ? [(r: Rezeptdokument) => herausnehmen(r, o.id)] : []) : [() => [fuers_rezept(z)]];
		});
		return zeile(`schritt_neu:${s.id}`, 'schritt_neu', satz(s), 'Schritt', '', 'neu', (r) => {
			const hinter = davor.findLast((x) => r.schritte.some((y) => y.id === x));
			const nach = s.nach?.flatMap((x) => im_rezept(x) ?? []).filter((x) => r.schritte.some((y) => y.id === x));
			const schritt = { ...neu, zutaten: zutaten.flatMap((f) => f(r)) };
			const i = hinter ? r.schritte.findIndex((x) => x.id === hinter) + 1 : 0;
			const warten = warten_auf(r.schritte);
			const davor_ = i > 0 ? [r.schritte[i - 1].id] : [];
			const seine = nach && (nach.length > 0 || s.nach!.length === 0) ? nach : davor_;
			// Wer hier auf ihn wartet, wartet auch dort auf ihn, und nicht mehr auf das, worauf er selbst wartet.
			r.schritte.forEach((x, k) => {
				const j = d.schritte.findIndex((y) => im_rezept(y.id) === x.id);
				// Kam er erst inzwischen ins Rezept und wartet nur auf den vorigen, ist das jetzt der neue.
				const fremd = j < 0 && !von.schritte.some((y) => herkunft[y.id] === x.id);
				const auf = j >= 0 ? warten_auf(d.schritte)[j] : fremd && k === i && x.nach === null ? [s.id] : [];
				if (auf.includes(s.id)) warten[k] = [...warten[k], id];
			});
			const schritte = [...r.schritte];
			schritte.splice(i, 0, schritt);
			warten.splice(i, 0, seine);
			r.schritte = warten_setzen(schritte, warten);
		}, RANG.schritt_neu);
	}

	/* --- Der Kopf ------------------------------------------------------ */

	const KOPF = 'Rezept';
	const kopf = (id: string, name: string, teil: Partial<Rezeptdokument>, alt: string, neu: string) => {
		aus.push(zeile(id, 'angabe', KOPF, name, alt, neu, (r) => void Object.assign(r, teil)));
	};
	if (d.titel && d.titel !== von.titel && d.titel !== original.titel) kopf('titel', 'Name', { titel: d.titel }, original.titel, d.titel);
	for (const [f, name] of [['beschreibung', 'Beschreibung'], ['quelle', 'Quelle']] as const)
		if (d[f] !== von[f] && d[f] !== original[f]) kopf(f, name, { [f]: d[f] }, original[f] ?? '', d[f] ?? '');
	const portionen = Math.max(1, Math.round(original.portionen * faktor));
	if (d.portionen !== von.portionen && d.portionen !== portionen)
		kopf('portionen', 'Portionen', { portionen: Math.max(1, Math.round(d.portionen / faktor)) }, String(portionen), String(d.portionen));
	const minuten = (x: number | null) => (x === null ? '' : dauer_text(x * 60));
	if (d.dauer_minuten !== von.dauer_minuten && d.dauer_minuten !== original.dauer_minuten)
		kopf('dauer', 'Dauer', { dauer_minuten: d.dauer_minuten }, minuten(original.dauer_minuten), minuten(d.dauer_minuten));
	if (d.bildId !== von.bildId && foto_fuers_rezept(d.bildId, 'neu') !== original.bildId)
		kopf('titelbild', 'Titelbild', { bildId: foto_fuers_rezept(d.bildId, original.bildId) }, foto_text(original.bildId, 'altes'), foto_text(d.bildId, 'neues'));

	const beide = (id: string) => (schritt_im(d, id) && schritt_im(von, id) ? alter_schritt(id)?.id : undefined);
	const folge = d.schritte.flatMap((s) => beide(s.id) ?? []);
	const umsortiert = !gleich(folge, von.schritte.flatMap((s) => beide(s.id) ?? []));
	const [wartet, wartete] = [wartezeiten(d, beide), wartezeiten(von, beide)];
	const neu_warten = new Map([...wartet].filter(([id, w]) => !gleich(w, wartete.get(id))));
	if (umsortiert || neu_warten.size > 0) {
		const ordnen = (r: Rezeptdokument) => {
			const bisher = new Map(warten_auf(r.schritte).map((w, i) => [r.schritte[i].id, w]));
			const schritte = umstellen(r.schritte, folge);
			r.schritte = ohne_kreis(warten_setzen(schritte, schritte.map((s) => neu_warten.get(s.id) ?? bisher.get(s.id)!)));
		};
		const probe = { ...original };
		ordnen(probe);
		const ordnung = (x: Rezeptdokument) => x.schritte.map((s, i) => [s.id, warten_auf(x.schritte)[i].sort()]);
		if (!gleich(ordnung(probe), ordnung(original))) {
			const andere = !gleich(probe.schritte.map((s) => s.id), original.schritte.map((s) => s.id));
			aus.push(zeile('ordnung', 'ablauf', KOPF, andere ? 'Reihenfolge der Schritte' : 'Zeitplan', andere ? 'alte' : 'alter', andere ? 'neue' : 'neuer', ordnen, RANG.ordnung));
		}
	}

	/* --- Der Reihe nach ------------------------------------------------ */

	/** Was im Rezept schon davor steht, das Nächste zuletzt. */
	const davor: string[] = [];
	for (const s of d.schritte) {
		const [o, v, id] = [alter_schritt(s.id), schritt_im(von, s.id), neue_ids.get(s.id)];
		const eigene = o && v ? schritt_zeilen(s, v, o) : id ? [neuer_schritt(s, id, [...davor])] : [];
		// Zeit und Foto stehen hinter den Zutaten, wie überall.
		const hinten = (x: Stelle) => x.a.art === 'zeit' || x.a.art === 'foto';
		aus.push(...eigene.filter((x) => !hinten(x)));
		zutaten_vergleichen(s.zutaten, s, v ? o?.id : undefined);
		aus.push(...eigene.filter(hinten));
		const da = im_rezept(s.id);
		if (da) davor.push(da);
	}
	zutaten_vergleichen(d.zutaten, undefined, null);

	const da = new Set([...d.schritte, ...alle_zutaten(d)].map((x) => x.id));
	for (const v of von.schritte) {
		const o = alter_schritt(v.id);
		if (o && !da.has(v.id))
			aus.push(zeile(`schritt_weg:${v.id}`, 'schritt_weg', satz(o), 'Schritt', 'da', '', (r) => void (r.schritte = schritt_entfernen(r, o.id).schritte), RANG.weg));
		else for (const z of v.zutaten) weg(z, satz(o));
	}
	for (const z of von.zutaten) weg(z, 'Ohne Schritt');
	return aus;

	function weg(v: Zutatzeile, schritt: string) {
		const o = alte_zutat(v.id);
		if (!o || da.has(v.id)) return;
		aus.push(zeile(`zutat_weg:${v.id}`, 'zutat_weg', schritt, o.name, menge_text(zutat_umrechnen(o, faktor), 'dabei'), '', (r) => void herausnehmen(r, o.id), RANG.weg));
	}
}

/** So viel von einem Rezept lässt sich in ein anderes nehmen (`dokument_pruefen()`). */
export const anteil = (x: number) => Math.min(100, Math.max(0.01, Number(x.toFixed(4))));

/** Nimmt eine Zutat heraus, wo immer sie steht. */
function herausnehmen(r: Rezeptdokument, id: string): Zutatzeile[] {
	for (const l of [...r.schritte.map((s) => s.zutaten), r.zutaten]) {
		const i = l.findIndex((z) => z.id === id);
		if (i >= 0) return l.splice(i, 1);
	}
	return [];
}
const ohne_kreis = (schritte: Rezeptschritt[]) => (hat_kreis(vorgaenger(schritte)) ? schritte.map((s) => ({ ...s, nach: null })) : schritte);

export const vergleichen = (original: Rezeptdokument, a: Aufnahme, vorlage: Vorlage): Abweichung[] => stellen(original, a, vorlage, new Map()).map((x) => x.a);

/** Zeilen, die ändern, was an einer fraglichen Stelle steht (lib/fraglich.ts). */
const AN_DER_STELLE = /^(?:titel|portionen|(?:name|menge|text|hitze|zeit):.*)$/;

/**
 * Was „bitte nachsehen“ heißt (lib/fraglich.ts): Ein Vermerk am Rezept geht,
 * wenn seine Stelle mit einer gewählten Zeile neu ist oder ihn jemand in der
 * Aufnahme bestätigt hat. Ist die Änderung daran abgewählt, steht im Rezept
 * weiter das Fragliche. Neue Einträge bringen ihren Vermerk mit.
 */
function vermerke(original: Rezeptdokument, r: Rezeptdokument, { dokument: d, lage }: Aufnahme, von: Rezeptdokument, abgewaehlt: readonly string[], neue_eintraege: ReadonlyMap<string, string>): string[] {
	const offen = new Set(d.fraglich ?? []);
	const da = new Set(nur_vorhandenes(d, von.fraglich ?? []));
	const nicht_genommen = new Set(abgewaehlt.filter((x) => AN_DER_STELLE.test(x)).map((x) => x.slice(x.indexOf(':') + 1)));
	const bestaetigt = new Set([...da].filter((x) => !offen.has(x) && !nicht_genommen.has(x)).map((x) => lage.herkunft[x] ?? x));
	const bleibt = geaendertes_bestaetigen(original, { ...r, fraglich: (original.fraglich ?? []).filter((x) => !bestaetigt.has(x)) }).fraglich;
	return nur_vorhandenes(r, [...bleibt, ...[...offen].flatMap((x) => neue_eintraege.get(x) ?? [])]);
}

/** Das Rezept mit den Abweichungen in `mit`. `fotos`: Foto der Aufnahme → seine Kopie am Rezept. */
export function abweichungen_uebernehmen(
	original: Rezeptdokument,
	a: Aufnahme,
	vorlage: Vorlage,
	mit: ReadonlySet<string>,
	fotos: ReadonlyMap<string, string> = new Map()
): Rezeptdokument {
	const r = structuredClone(original);
	const neue_eintraege = new Map<string, string>();
	const alle = stellen(original, a, vorlage, fotos, neue_eintraege).sort((x, y) => x.rang - y.rang);
	for (const x of alle) if (mit.has(x.a.id)) x.tun(r);
	r.schritte = ohne_kreis(r.schritte);
	// Wer jetzt auf andere wartet als zuvor, nennt nur die letzten davon.
	const plan = (x: Rezeptdokument) => new Map(warten_auf(x.schritte).map((w, i) => [x.schritte[i].id, w]));
	const [vorher, jetzt] = [plan(original), plan(r)];
	r.schritte = warten_setzen(r.schritte, r.schritte.map((s) => (gleich(vorher.get(s.id), jetzt.get(s.id)) ? jetzt.get(s.id)! : ohne_umwege(jetzt.get(s.id)!, jetzt))));
	r.fraglich = vermerke(original, r, a, vorlage.dokument, alle.flatMap((x) => (mit.has(x.a.id) ? [] : [x.a.id])), neue_eintraege);
	return r;
}
