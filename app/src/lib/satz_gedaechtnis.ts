/**
 * Steht an einem Schritt gleich wieder der Satz von eben, gelten auch seine
 * Zeilen von eben (2026-12-27). Wer „50 g Zucker“ in „50 g Honig“ ändert und
 * wieder zurück, soll nicht beides auf der Einkaufsliste haben. Aus den beiden
 * Sätzen allein lässt sich das nicht immer erkennen (satz_mengen.ts).
 *
 * Nur der Satz direkt davor, und nur, solange nichts anderes gilt: Hat jemand
 * inzwischen eine Zeile geändert oder zu einer seiner Zutaten eine Menge
 * getippt, wird gelesen wie immer.
 */
import { satz_uebernehmen } from './rezept_bearbeiten';
import type { Rezeptdokument, Zutatzeile } from './rezept_dokument';
import { satz_lesen } from './satz_lesen';
import { dieselbe, satz_anfang, stellen_von } from './satz_zutaten';

const glatt = (t: string) => t.trim().replace(/\s+/g, ' ').replace(/[\s.,;:!?]+$/, '').toLocaleLowerCase('de');
/** Welches Lebensmittel es ist, trägt der Server nach, das ist keine Änderung. */
const inhalt = (l: readonly Zutatzeile[]) => JSON.stringify(l.map(({ lebensmittelId: _, ...z }) => z));

export class Satzgedaechtnis {
	/** Je Schritt der Satz vor dem letzten Lesen mit seinen Zeilen, und was danach an den Zeilen stand. */
	#davor = new Map<string, { text: string; zutaten: readonly Zutatzeile[]; danach: string }>();

	/** Wie `satz_uebernehmen()`, `vorher` ist der Satz beim Betreten. */
	lesen(d: Rezeptdokument, id: string, vorher: string): Rezeptdokument {
		const gelesen = satz_uebernehmen(d, id, vorher);
		const s = d.schritte.find((x) => x.id === id);
		if (!s || gelesen === d) return gelesen;
		const davor = this.#davor.get(id);
		// Ein leerer Satz sagt nichts über die Zeilen: Wer ihn löscht, um neu anzufangen, behält sie.
		const wieder = davor && glatt(s.text) !== '' && glatt(s.text) === glatt(davor.text) && davor.danach === inhalt(s.zutaten) ? davor : undefined;
		const id_von = (z: Zutatzeile) => s.zutaten.find((x) => x.id === z.id && x.name === z.name)?.lebensmittelId ?? z.lebensmittelId;
		const neu: Rezeptdokument = wieder
			? { ...gelesen, schritte: gelesen.schritte.map((x) => (x.id === id ? { ...x, text: satz_anfang(s.text.trim().replace(/\s+/g, ' ')), zutaten: wieder.zutaten.map((z) => ({ ...z, lebensmittelId: id_von(z) })) } : x)) }
			: gelesen;
		const { text, zutaten } = neu.schritte.find((x) => x.id === id)!;
		// Aus „300 g Mehl sieben“ wird „Mehl sieben“, wie es eben schon dastand, nur gehören jetzt 300 g dazu.
		const geblieben = satz_lesen(text).zutaten;
		const berichtigt = satz_lesen(s.text).zutaten.some((z) => stellen_von(vorher, z.name).length > 0 && !geblieben.some((x) => dieselbe(x.name, z.name)));
		if (berichtigt) this.#davor.delete(id);
		else this.#davor.set(id, { text: vorher, zutaten: s.zutaten, danach: inhalt(zutaten) });
		return neu;
	}
}
