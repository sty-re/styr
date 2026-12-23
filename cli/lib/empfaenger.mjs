/**
 * Manche Befehle schicken etwas an einen Anbieter, den die Instanz
 * eingerichtet hat: Fotos, Text oder eine Aufnahme (docs/ki.md). Der Server
 * verlangt dafür die Kennung der Empfänger, die jemand gesehen hat. Hier fragt
 * das Terminal einmal und merkt es sich je Server, bis sich etwas ändert.
 */
import { createInterface } from 'node:readline/promises';
import { sauber } from './ausgabe.mjs';
import { Abbruch } from './fehler.mjs';
import { gemerkte_empfaenger, empfaenger_merken } from './zugang.mjs';

/** Setzt `empfaenger` in die Eingabe. Wer `--empfaenger` selbst angibt, hat schon nachgesehen. */
export async function empfaenger_klaeren({ adresse }, befehl, eingabe) {
	const e = befehl.empfaenger;
	if (!e || eingabe.empfaenger !== undefined) return;
	if (!gemerkte_empfaenger(adresse).includes(e.kennung)) {
		if (!process.stdin.isTTY || !process.stderr.isTTY)
			throw new Abbruch(`${sauber(e.satz)} Das hat hier noch niemand bestätigt. Einmal im Terminal aufrufen, oder mit --empfaenger ${e.kennung}`);
		const frage = createInterface({ input: process.stdin, output: process.stderr });
		const antwort = await frage.question(`${sauber(e.satz)} Weiter? [j/N] `);
		frage.close();
		if (!/^(j|ja|y|yes)$/i.test(antwort.trim())) throw new Abbruch('Abgebrochen, es ging nichts hinaus.');
		empfaenger_merken(adresse, e.kennung);
	}
	eingabe.empfaenger = e.kennung;
}
