/**
 * Nachgekocht und dabei aufgenommen (2026-12-23): Was war anders als im
 * Rezept, und was davon soll ins Rezept? Rein, verglichen wird mit dem
 * Rezept, wie es jetzt ist: Hat es inzwischen jemand geändert, bleibt
 * das stehen, und nur die gewählten Abweichungen kommen dazu.
 */
import { gramm, menge_im_satz, schritt_leer, type Aufnahme } from './aufnahme';
import { falten } from './eingabe';
import { menge_glaetten, zeit_glaetten } from './glaetten';
import { gleiche_einheit } from './menge';
import { menge_umrechnen, text_umrechnen, zutat_umrechnen } from './portionen';
import { alle_zutaten, type Rezeptdokument, type Rezeptschritt, type Zutatzeile } from './rezept_dokument';
import { dauer_text } from './schritt_details';

export type Abweichung = {
	/** Art und Id des Eintrags in der Aufnahme. */
	id: string;
	art: 'menge' | 'zeit' | 'name' | 'text' | 'foto' | 'zutat_neu' | 'zutat_weg' | 'schritt_neu' | 'schritt_weg';
	/** Der Schritt, zu dem es gehört. */
	schritt: string;
	name: string;
	/** Im Rezept und beim Kochen. Leer: gibt es dort nicht. */
	alt: string;
	neu: string;
};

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

/** Das nachgekochte Rezept für sich, als Variante: mit dem, was wirklich hineinkam. */
export function gemessenes_einsetzen(d: Rezeptdokument): Rezeptdokument {
	const zutat = (z: Zutatzeile) => ({ ...z, menge: andere_menge(z.gemessen, z.menge, z.einheit) ?? (z.gemessen !== null && z.gemessen === z.menge && gleiche_einheit(z.einheit, 'g') ? menge_glaetten(z.menge) : z.menge) });
	return {
		...d,
		zutaten: d.zutaten.map(zutat),
		schritte: d.schritte.map((s) => ({ ...s, dauer_s: andere_zeit(s.dauer_gemessen_s, s.dauer_s) ?? s.dauer_s, zutaten: s.zutaten.map(zutat) }))
	};
}

type Stelle = { a: Abweichung; tun: (d: Rezeptdokument) => void };

function stellen(original: Rezeptdokument, { dokument: d, lage }: Aufnahme, fotos: ReadonlyMap<string, string>): Stelle[] {
	const aus: Stelle[] = [];
	const faktor = d.portionen / original.portionen;
	const schritt_im = (x: Rezeptdokument, id: string) => x.schritte.find((s) => s.id === id);
	const zutat_im = (x: Rezeptdokument, id: string) => alle_zutaten(x).find((z) => z.id === id);

	/** Eine Zutat aus der Aufnahme, wie sie ins Rezept kommt: geglättet und auf seine Portionen. */
	const fuers_rezept = (z: Zutatzeile): Zutatzeile => {
		const menge = z.gemessen !== null && gleiche_einheit(z.einheit, 'g') ? menge_glaetten(z.gemessen) : z.menge;
		return { ...z, id: crypto.randomUUID(), gemessen: null, menge: menge === null ? null : menge_umrechnen(menge, z.einheit, 1 / faktor) };
	};

	const zutaten_vergleichen = (zutaten: Zutatzeile[], s: Rezeptschritt | undefined, ziel: string | null) => {
		for (const z of zutaten) {
			const alt = lage.herkunft[z.id] ? zutat_im(original, lage.herkunft[z.id]) : undefined;
			if (!alt) {
				// Aus dem Rezept, aber dort inzwischen gelöscht: bleibt gelöscht.
				if (lage.herkunft[z.id]) continue;
				const neu = fuers_rezept(z);
				aus.push({
					a: { id: `zutat_neu:${z.id}`, art: 'zutat_neu', schritt: satz(s), name: z.name, alt: '', neu: menge_im_satz(zutat_umrechnen(neu, faktor)) },
					tun: (r) => void ((ziel ? schritt_im(r, ziel)?.zutaten : undefined) ?? r.zutaten).push(neu)
				});
				continue;
			}
			if (falten(z.name) !== falten(alt.name))
				aus.push({
					a: { id: `name:${z.id}`, art: 'name', schritt: satz(s), name: 'Zutat', alt: alt.name, neu: z.name },
					tun: (r) => void Object.assign(zutat_im(r, alt.id) ?? {}, { name: z.name, lebensmittelId: z.lebensmittelId })
				});
			const soll = zutat_umrechnen(alt, faktor).menge;
			const menge = andere_menge(z.gemessen, soll, alt.einheit);
			if (menge === null) continue;
			aus.push({
				a: { id: `menge:${z.id}`, art: 'menge', schritt: satz(s), name: z.name, alt: menge_im_satz({ menge: soll, einheit: alt.einheit }), neu: menge_im_satz({ menge, einheit: alt.einheit }) },
				tun: (r) => void Object.assign(zutat_im(r, alt.id) ?? {}, { menge: alt.skaliert ? menge_umrechnen(menge, alt.einheit, 1 / faktor) : menge })
			});
		}
	};

	/** Was im Rezept schon davor steht, das Nächste zuletzt. */
	const davor: string[] = [];
	for (const s of d.schritte) {
		const alt = lage.herkunft[s.id] ? schritt_im(original, lage.herkunft[s.id]) : undefined;
		if (!alt) {
			if (lage.herkunft[s.id] || schritt_leer(s)) continue;
			const zeit = zeit_glaetten(s.dauer_gemessen_s ?? 0);
			const neu: Rezeptschritt = {
				...s,
				id: crypto.randomUUID(),
				text: text_umrechnen(s.text, 1 / faktor),
				nach: null,
				dauer_s: s.dauer_s ?? zeit,
				dauer_gemessen_s: null,
				bildId: s.bildId && (fotos.get(s.bildId) ?? null),
				zutaten: s.zutaten.map(fuers_rezept)
			};
			const hinter = [...davor];
			aus.push({
				a: { id: `schritt_neu:${s.id}`, art: 'schritt_neu', schritt: satz(s), name: 'Schritt', alt: '', neu: 'neu' },
				tun: (r) => void r.schritte.splice(r.schritte.findLastIndex((x) => hinter.includes(x.id)) + 1, 0, neu)
			});
			davor.push(neu.id);
			continue;
		}
		davor.push(alt.id);
		if (s.text !== text_umrechnen(alt.text, faktor))
			aus.push({
				a: { id: `text:${s.id}`, art: 'text', schritt: satz(s), name: 'Text', alt: alt.text, neu: s.text },
				tun: (r) => void Object.assign(schritt_im(r, alt.id) ?? {}, { text: text_umrechnen(s.text, 1 / faktor), platz: s.platz, laeuft_allein: s.laeuft_allein })
			});
		zutaten_vergleichen(s.zutaten, s, alt.id);
		const zeit = andere_zeit(s.dauer_gemessen_s, alt.dauer_s);
		if (zeit !== null)
			aus.push({
				a: { id: `zeit:${s.id}`, art: 'zeit', schritt: satz(s), name: 'Zeit', alt: alt.dauer_s === null ? '' : dauer_text(alt.dauer_s), neu: dauer_text(zeit) },
				tun: (r) => void Object.assign(schritt_im(r, alt.id) ?? {}, { dauer_s: zeit })
			});
		if (s.bildId && lage.herkunft[s.bildId] !== alt.bildId)
			aus.push({
				a: { id: `foto:${s.id}`, art: 'foto', schritt: satz(s), name: 'Foto', alt: alt.bildId ? 'altes' : '', neu: 'neues' },
				tun: (r) => void Object.assign(schritt_im(r, alt.id) ?? {}, { bildId: fotos.get(s.bildId!) ?? alt.bildId })
			});
	}
	zutaten_vergleichen(d.zutaten, undefined, null);

	const da = new Set([...d.schritte, ...alle_zutaten(d)].map((x) => lage.herkunft[x.id]));
	const kannte = new Set(Object.values(lage.herkunft));
	for (const s of original.schritte) {
		if (kannte.has(s.id) && !da.has(s.id)) {
			aus.push({
				a: { id: `schritt_weg:${s.id}`, art: 'schritt_weg', schritt: satz(s), name: 'Schritt', alt: 'da', neu: '' },
				tun: (r) => {
					r.schritte = r.schritte.filter((x) => x.id !== s.id);
				}
			});
			continue;
		}
		for (const z of s.zutaten) if (kannte.has(z.id) && !da.has(z.id)) aus.push(weg(z, satz(s)));
	}
	for (const z of original.zutaten) if (kannte.has(z.id) && !da.has(z.id)) aus.push(weg(z, 'Ohne Schritt'));
	return aus;

	function weg(z: Zutatzeile, schritt: string): Stelle {
		return {
			a: { id: `zutat_weg:${z.id}`, art: 'zutat_weg', schritt, name: z.name, alt: menge_im_satz(zutat_umrechnen(z, faktor)), neu: '' },
			tun: (r) => {
				for (const s of r.schritte) s.zutaten = s.zutaten.filter((x) => x.id !== z.id);
				r.zutaten = r.zutaten.filter((x) => x.id !== z.id);
			}
		};
	}
}

export const vergleichen = (original: Rezeptdokument, a: Aufnahme): Abweichung[] => stellen(original, a, new Map()).map((x) => x.a);

/** Das Rezept mit den Abweichungen, ohne die in `ohne`. `fotos`: Foto der Aufnahme → seine Kopie am Rezept. */
export function abweichungen_uebernehmen(original: Rezeptdokument, a: Aufnahme, ohne: ReadonlySet<string>, fotos: ReadonlyMap<string, string> = new Map()): Rezeptdokument {
	const d = structuredClone(original);
	for (const x of stellen(original, a, fotos)) if (!ohne.has(x.a.id)) x.tun(d);
	return d;
}
