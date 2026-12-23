/**
 * Nachgekocht und dabei aufgenommen (2026-12-23): Was war anders als im
 * Rezept, und was davon soll ins Rezept? Rein.
 *
 * Anders ist, was sich gegenüber der **Vorlage** geändert hat, der Kopie
 * vom Beginn. Übernommen wird in das Rezept, wie es **jetzt** ist: Hat es
 * inzwischen jemand geändert, bleibt das stehen. Was am Entwurf im Editor
 * geschah und keine eigene Zeile hat (Name, Hitze, Reihenfolge), kommt
 * ohne zu fragen mit, zusammengeführt wie im Editor.
 */
import { gramm, menge_im_satz, schritt_leer, type Aufnahme } from './aufnahme';
import { zusammenfuehren } from './rezept_abgleich';
import { falten } from './eingabe';
import { geaendertes_bestaetigen } from './fraglich';
import { menge_glaetten, zeit_glaetten } from './glaetten';
import { gleiche_einheit } from './menge';
import { schritt_entfernen } from './rezept_bearbeiten';
import { menge_umrechnen, text_umrechnen, zutat_umrechnen } from './portionen';
import { alle_zutaten, type Rezeptdokument, type Rezeptschritt, type Zutatzeile } from './rezept_dokument';
import { dauer_text } from './schritt_details';
import { neue_id } from './uuid';

/** Die Kopie, wie sie zu Beginn war, mit den Ids der Aufnahme. `faktor`: Portionen der Aufnahme je Portion des Rezepts. */
export type Vorlage = { faktor: number; dokument: Rezeptdokument };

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

const zutat_im = (x: Rezeptdokument, id: string) => alle_zutaten(x).find((z) => z.id === id);
const schritt_im = (x: Rezeptdokument, id: string) => x.schritte.find((s) => s.id === id);
/** Zusammengeführte Lebensmittel heißen anders und sind doch dasselbe. */
const gleiche_zutat = (a: Zutatzeile, b: Zutatzeile) =>
	a.lebensmittelId && b.lebensmittelId ? a.lebensmittelId === b.lebensmittelId : falten(a.name) === falten(b.name);
/** Im Editor steht jetzt eine andere Menge als zu Beginn. Die gilt dann, nicht das Gewogene. */
const menge_berichtigt = (z: Zutatzeile, v: Zutatzeile | undefined) => !!v && (z.menge !== v.menge || z.einheit !== v.einheit);

/** Das nachgekochte Rezept für sich, als Variante: mit dem, was wirklich hineinkam. */
export function gemessenes_einsetzen(d: Rezeptdokument, vorlage: Rezeptdokument): Rezeptdokument {
	const zutat = (z: Zutatzeile): Zutatzeile => {
		const v = zutat_im(vorlage, z.id);
		if (menge_berichtigt(z, v)) return z;
		if (v) return { ...z, menge: andere_menge(z.gemessen, z.menge, z.einheit) ?? z.menge };
		return z.gemessen !== null && z.gemessen === z.menge && gleiche_einheit(z.einheit, 'g') ? { ...z, menge: menge_glaetten(z.menge) } : z;
	};
	return {
		...d,
		zutaten: d.zutaten.map(zutat),
		schritte: d.schritte.map((s) => {
			const v = schritt_im(vorlage, s.id);
			const berichtigt = !!v && v.dauer_s !== s.dauer_s;
			return { ...s, dauer_s: (berichtigt ? null : andere_zeit(s.dauer_gemessen_s, s.dauer_s)) ?? s.dauer_s, zutaten: s.zutaten.map(zutat) };
		})
	};
}

/** `neu`: Id in der Aufnahme und die, unter der die neue Zeile ins Rezept kommt. */
type Stelle = { a: Abweichung; tun: (d: Rezeptdokument) => void; neu?: [string, string][] };

function stellen(original: Rezeptdokument, { dokument: d, lage }: Aufnahme, vorlage: Vorlage, fotos: ReadonlyMap<string, string>): Stelle[] {
	const aus: Stelle[] = [];
	const { faktor } = vorlage;

	/** Eine Zutat aus der Aufnahme, wie sie ins Rezept kommt: geglättet und auf seine Portionen. */
	const fuers_rezept = (z: Zutatzeile): Zutatzeile => {
		const menge = z.gemessen !== null && z.gemessen === z.menge && gleiche_einheit(z.einheit, 'g') ? menge_glaetten(z.gemessen) : z.menge;
		return { ...z, id: neue_id(), gemessen: null, menge: menge === null ? null : menge_umrechnen(menge, z.einheit, 1 / faktor) };
	};

	const zutaten_vergleichen = (zutaten: Zutatzeile[], s: Rezeptschritt | undefined, ziel: string | null) => {
		for (const z of zutaten) {
			const herkunft = lage.herkunft[z.id];
			if (!herkunft) {
				const neu = fuers_rezept(z);
				aus.push({
					a: { id: `zutat_neu:${z.id}`, art: 'zutat_neu', schritt: satz(s), name: z.name, alt: '', neu: menge_im_satz(zutat_umrechnen(neu, faktor)) },
					tun: (r) => void ((ziel ? schritt_im(r, ziel)?.zutaten : undefined) ?? r.zutaten).push(neu),
					neu: [[z.id, neu.id]]
				});
				continue;
			}
			const [alt, v] = [zutat_im(original, herkunft), zutat_im(vorlage.dokument, z.id)];
			// Am Rezept inzwischen gelöscht: bleibt gelöscht.
			if (!alt || !v) continue;
			if (!gleiche_zutat(z, v))
				aus.push({
					a: { id: `name:${z.id}`, art: 'name', schritt: satz(s), name: 'Zutat', alt: alt.name, neu: z.name },
					tun: (r) => void Object.assign(zutat_im(r, alt.id) ?? {}, { name: z.name, lebensmittelId: z.lebensmittelId })
				});
			const soll = zutat_umrechnen(alt, faktor).menge;
			const berichtigt = menge_berichtigt(z, v);
			const [menge, einheit] = berichtigt ? [z.menge, z.einheit] : [andere_menge(z.gemessen, soll, alt.einheit), alt.einheit];
			if (menge === null && !berichtigt) continue;
			aus.push({
				a: { id: `menge:${z.id}`, art: 'menge', schritt: satz(s), name: z.name, alt: menge_im_satz({ menge: soll, einheit: alt.einheit }), neu: menge_im_satz({ menge, einheit }) },
				tun: (r) => void Object.assign(zutat_im(r, alt.id) ?? {}, { menge: menge !== null && alt.skaliert ? menge_umrechnen(menge, einheit, 1 / faktor) : menge, einheit })
			});
		}
	};

	/** Was im Rezept schon davor steht, das Nächste zuletzt. */
	const davor: string[] = [];
	for (const s of d.schritte) {
		const herkunft = lage.herkunft[s.id];
		if (!herkunft) {
			if (schritt_leer(s)) continue;
			const neu: Rezeptschritt = {
				...s,
				id: neue_id(),
				text: text_umrechnen(s.text, 1 / faktor),
				nach: null,
				dauer_s: s.dauer_s ?? zeit_glaetten(s.dauer_gemessen_s ?? 0),
				dauer_gemessen_s: null,
				bildId: s.bildId && (fotos.get(s.bildId) ?? null),
				zutaten: s.zutaten.map(fuers_rezept)
			};
			const hinter = [...davor];
			aus.push({
				a: { id: `schritt_neu:${s.id}`, art: 'schritt_neu', schritt: satz(s), name: 'Schritt', alt: '', neu: 'neu' },
				tun: (r) => void r.schritte.splice(r.schritte.findLastIndex((x) => hinter.includes(x.id)) + 1, 0, neu),
				neu: [[s.id, neu.id], ...s.zutaten.map((z, i): [string, string] => [z.id, neu.zutaten[i].id])]
			});
			davor.push(neu.id);
			continue;
		}
		const [alt, v] = [schritt_im(original, herkunft), schritt_im(vorlage.dokument, s.id)];
		if (!alt || !v) continue;
		davor.push(alt.id);
		if (s.text !== v.text)
			aus.push({
				a: { id: `text:${s.id}`, art: 'text', schritt: satz(s), name: 'Text', alt: alt.text, neu: s.text },
				tun: (r) => void Object.assign(schritt_im(r, alt.id) ?? {}, { text: text_umrechnen(s.text, 1 / faktor), platz: s.platz, laeuft_allein: s.laeuft_allein })
			});
		zutaten_vergleichen(s.zutaten, s, alt.id);
		const berichtigt = s.dauer_s !== v.dauer_s;
		const zeit = berichtigt ? s.dauer_s : andere_zeit(s.dauer_gemessen_s, alt.dauer_s);
		if (berichtigt || zeit !== null)
			aus.push({
				a: { id: `zeit:${s.id}`, art: 'zeit', schritt: satz(s), name: 'Zeit', alt: alt.dauer_s === null ? '' : dauer_text(alt.dauer_s), neu: zeit === null ? '' : dauer_text(zeit) },
				tun: (r) => void Object.assign(schritt_im(r, alt.id) ?? {}, { dauer_s: zeit })
			});
		if (s.bildId !== v.bildId)
			aus.push({
				a: { id: `foto:${s.id}`, art: 'foto', schritt: satz(s), name: 'Foto', alt: alt.bildId ? 'altes' : '', neu: s.bildId ? 'neues' : '' },
				tun: (r) => void Object.assign(schritt_im(r, alt.id) ?? {}, { bildId: s.bildId && (fotos.get(s.bildId) ?? alt.bildId) })
			});
	}
	zutaten_vergleichen(d.zutaten, undefined, null);

	const da = new Set([...d.schritte, ...alle_zutaten(d)].map((x) => x.id));
	for (const v of vorlage.dokument.schritte) {
		const alt = schritt_im(original, lage.herkunft[v.id]);
		if (alt && !da.has(v.id)) {
			aus.push({
				a: { id: `schritt_weg:${v.id}`, art: 'schritt_weg', schritt: satz(alt), name: 'Schritt', alt: 'da', neu: '' },
				tun: (r) => {
					r.schritte = schritt_entfernen(r, alt.id).schritte;
				}
			});
		} else for (const z of v.zutaten) weg(z, satz(alt));
	}
	for (const z of vorlage.dokument.zutaten) weg(z, 'Ohne Schritt');
	return aus;

	function weg(v: Zutatzeile, schritt: string) {
		const alt = zutat_im(original, lage.herkunft[v.id]);
		if (!alt || da.has(v.id)) return;
		aus.push({
			a: { id: `zutat_weg:${v.id}`, art: 'zutat_weg', schritt, name: alt.name, alt: menge_im_satz(zutat_umrechnen(alt, faktor)), neu: '' },
			tun: (r) => {
				for (const s of r.schritte) s.zutaten = s.zutaten.filter((x) => x.id !== alt.id);
				r.zutaten = r.zutaten.filter((x) => x.id !== alt.id);
			}
		});
	}
}

/** Was im Editor am Entwurf geschah und in keiner Zeile steht: Name, Titelbild, Quelle, Hitze, Platz, Überschriften, Reihenfolge, worauf ein Schritt wartet. */
function uebriges(original: Rezeptdokument, d: Rezeptdokument, vorlage: Vorlage, herkunft: Record<string, string>, fotos: ReadonlyMap<string, string>): Rezeptdokument {
	const von = vorlage.dokument;
	const portionen = d.portionen === von.portionen ? original.portionen : Math.max(1, Math.round(d.portionen / vorlage.faktor));
	/** Nur der Rahmen, mit den Ids des Rezepts. Alles mit eigener Zeile ist leer. */
	const rahmen = (x: Rezeptdokument, ids: (id: string) => string | undefined): Rezeptdokument => ({
		...x,
		zutaten: [],
		schritte: x.schritte.flatMap((s) => {
			const id = ids(s.id);
			return id ? [{ ...s, id, text: '', dauer_s: null, dauer_gemessen_s: null, bildId: null, unterrezept: null, zutaten: [], nach: s.nach?.flatMap((n) => ids(n) ?? []) ?? null }] : [];
		})
	});
	const alt = rahmen({ ...von, portionen: original.portionen, bildId: von.bildId && (herkunft[von.bildId] ?? null) }, (id) => herkunft[id]);
	// Mit einem anderen Verb kommen Platz und „läuft allein“ zusammen mit dem Text, oder gar nicht.
	const jetzt = rahmen({ ...d, portionen, bildId: d.bildId && (fotos.get(d.bildId) ?? null), schritte: d.schritte.map((s) => {
		const v = schritt_im(von, s.id);
		return v && v.text !== s.text ? { ...s, platz: v.platz, laeuft_allein: v.laeuft_allein } : s;
	}) }, (id) => herkunft[id]);
	const { dokument: neu } = zusammenfuehren(alt, jetzt, rahmen(original, (id) => id));
	const voll = new Map(original.schritte.map((s) => [s.id, s]));
	const schritte = neu.schritte.map((s): Rezeptschritt => {
		const o = voll.get(s.id)!;
		return { ...s, text: o.text, dauer_s: o.dauer_s, bildId: o.bildId, unterrezept: o.unterrezept, zutaten: structuredClone(o.zutaten) };
	});
	// Was beim Aufnehmen herausfiel, geht nur, wenn seine Zeile gewählt ist.
	original.schritte.forEach((o, i) => {
		if (schritte.some((s) => s.id === o.id)) return;
		const vor = original.schritte.slice(0, i).findLast((x) => schritte.some((s) => s.id === x.id));
		schritte.splice(vor ? schritte.findIndex((s) => s.id === vor.id) + 1 : 0, 0, structuredClone(o));
	});
	return { ...neu, schritte, zutaten: structuredClone(original.zutaten) };
}

export const vergleichen = (original: Rezeptdokument, a: Aufnahme, vorlage: Vorlage): Abweichung[] => stellen(original, a, vorlage, new Map()).map((x) => x.a);

/** Das Rezept mit den Abweichungen, ohne die in `ohne`. `fotos`: Foto der Aufnahme → seine Kopie am Rezept. */
export function abweichungen_uebernehmen(
	original: Rezeptdokument,
	a: Aufnahme,
	vorlage: Vorlage,
	ohne: ReadonlySet<string>,
	fotos: ReadonlyMap<string, string> = new Map()
): Rezeptdokument {
	const d = uebriges(original, a.dokument, vorlage, a.lage.herkunft, fotos);
	const gewaehlt = stellen(original, a, vorlage, fotos).filter((x) => !ohne.has(x.a.id));
	for (const x of gewaehlt) x.tun(d);
	// Was am Entwurf jemand bestätigt oder geändert hat, ist auch am Rezept angesehen. Nicht, wenn die Änderung hier abgewählt ist.
	const offen = new Set(a.dokument.fraglich);
	const abgewaehlt = new Set([...ohne].map((x) => x.slice(x.indexOf(':') + 1)));
	const bestaetigt = new Set((vorlage.dokument.fraglich ?? []).filter((x) => !offen.has(x) && !abgewaehlt.has(x)).map((x) => a.lage.herkunft[x] ?? x));
	const dazu = gewaehlt.flatMap((x) => x.neu ?? []).flatMap(([von, zu]) => (offen.has(von) ? [zu] : []));
	return geaendertes_bestaetigen(original, { ...d, fraglich: [...original.fraglich.filter((x) => !bestaetigt.has(x)), ...dazu] });
}
