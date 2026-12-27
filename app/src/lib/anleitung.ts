/**
 * Freier Text wird Schritte und umgekehrt (2026-12-23). Hinein geht es
 * beim Import von Webseiten und einmal je Rezept beim Umzug
 * (lib/server/rezept_umzug.ts), hinaus für die Schnittstelle und
 * „Teilen“.
 *
 * Je Satz ein Schritt, die Zutaten beim ersten Satz, der sie nennt.
 * Zeit und Hitze stehen danach auch als Felder am Schritt, dazu, wo er
 * läuft und ob ohne einen (lib/verben.ts). Was in keinem Satz vorkommt,
 * bleibt eine Zutat ohne Schritt.
 */
import { handlungen, kochschritte } from './kochschritte';
import { neuer_schritt, type Rezeptschritt, type Zutatzeile } from './rezept_dokument';
import { angaben_aus_text, schritt_details } from './schritt_details';
import { ablauf_ableiten } from './verben';

/** Ein Foto, wie es am freien Text hing: an der Stelle `nr` (wie `kochschritte()` zählt) und mit dem Text des Absatzes. */
export type Textfoto = { id: string; nr: number | null; schritt_text: string | null };

const gleich = (a: string, b: string) => a.replace(/\s+/g, ' ').trim() === b.replace(/\s+/g, ' ').trim();

export function anleitung_lesen(
	anleitung: string | null | undefined,
	zutaten: readonly Zutatzeile[],
	fotos: readonly Textfoto[] = [],
	/** Mehr Schritte entstehen nicht. Der Umzug alter Rezepte kennt keine Grenze. */
	hoechstens = Infinity
): { schritte: Rezeptschritt[]; zutaten: Zutatzeile[]; fotos_ohne: Textfoto[] } {
	const saetze = handlungen(anleitung).slice(0, hoechstens);
	const schritte = saetze.map((h) => {
		const angaben = angaben_aus_text(h.text);
		return neuer_schritt({ abschnitt: h.teil === 0 ? h.abschnitt : null, text: h.text, ...angaben, ...ablauf_ableiten(h.text, angaben) });
	});

	const offen = new Map(zutaten.map((z) => [z.id, z]));
	const zum_suchen = zutaten.map((z) => ({ id: z.id, bezeichnung: z.name, menge: z.menge, einheit: z.einheit }));
	for (const s of schritte)
		for (const { id } of schritt_details(s.text, zum_suchen).zutaten) {
			const z = offen.get(id);
			if (!z) continue;
			s.zutaten.push(z);
			offen.delete(id);
		}

	const absaetze = kochschritte(anleitung);
	const fotos_ohne: Textfoto[] = [];
	for (const f of fotos) {
		// Die Stelle gilt; fehlt sie, der Absatz mit demselben Text.
		const nr = f.nr !== null && absaetze[f.nr] ? f.nr : absaetze.findIndex((a) => gleich(a.text, f.schritt_text ?? ''));
		const s = schritte[saetze.findIndex((h) => h.nr === nr && h.teil === 0)];
		if (s && s.bildId === null) s.bildId = f.id;
		else fotos_ohne.push(f);
	}
	return { schritte, zutaten: [...offen.values()], fotos_ohne };
}

/** Die Schritte als Text: nummeriert, eine Leerzeile dazwischen, Überschriften ohne Nummer. */
export function anleitung_schreiben(schritte: readonly { abschnitt: string | null; text: string }[]): string | null {
	const mit_text = schritte.filter((s) => s.text || s.abschnitt);
	if (mit_text.length === 0) return null;
	if (mit_text.length === 1 && !mit_text[0].abschnitt) return mit_text[0].text;
	let n = 0;
	return mit_text
		.flatMap((s) => [...(s.abschnitt ? [`${s.abschnitt}:`] : []), ...(s.text ? [`${++n}. ${s.text}`] : [])])
		.join('\n\n');
}
