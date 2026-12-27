/**
 * Nachladen, ohne dass die Seite dabei verloren gehen kann. Scheitert ein
 * `invalidate`, lädt SvelteKit die ganze Seite neu oder zeigt die Fehlerseite,
 * und weg sind „Rückgängig“ und was in einem Blatt gerade getippt war. Hier
 * erfährt es davon nichts: Es bekommt keine Antwort und wartet, bis das
 * nächste Nachladen dieses ablöst.
 *
 * Weiß nichts von der App darum herum, damit jede sie so nehmen kann.
 */
import { untrack } from 'svelte';
import { navigating, page } from '$app/state';
import { behutsam_holen } from './behutsam';
import { adresse, nachgeladen, seite_holen, vergessen } from './seitenwechsel';

/** Länger wartet niemand darauf. Vielleicht hängt es. */
const HOECHSTENS_MS = 10_000;

type Abruf = { pfad: string; signal: AbortSignal; gescheitert: () => void };
/** Die Abrufe, die SvelteKit gleich für uns macht, der älteste zuerst. */
const unsere = new Set<Abruf>();

let eigentlich: typeof fetch | null = null;
/**
 * SvelteKit holt Daten mit `window.fetch` und lässt ausdrücklich zu, dass jemand es ersetzt. Gleich nach
 * dem Start aufrufen: Auch die erste Seite, die jemand öffnet, soll sicher sein (lib/seitenwechsel.ts).
 * Gibt das `fetch` von davor zurück.
 */
export function begleiten(): typeof fetch {
	if (eigentlich) return eigentlich;
	const holen = (eigentlich = window.fetch.bind(window));
	window.fetch = (was, wie) => {
		const url = was instanceof Request ? null : new URL(was, location.href);
		if (url?.origin !== location.origin) return holen(was, wie);
		// Wer etwas ändert, ändert vielleicht auch, was andere Seiten zeigen. Gelesen haben sie es womöglich noch, bevor die Antwort da ist.
		if (wie?.method && wie.method !== 'GET') return (vergessen(), holen(was, wie).finally(vergessen));
		if (!url.pathname.endsWith('/__data.json')) return holen(was, wie);
		// In die Angaben hinein statt in eine Kopie: An ihnen erkennt SvelteKit beim Entwickeln seine eigenen Abrufe.
		// `no-store`: Sonst wartet in Chrome jede Frage an dieselbe Adresse, bis die davor Antwort hat. Hängt die in einer toten Leitung, hülfe auch Nachfragen nicht.
		const mit = (signal: AbortSignal) => holen(was, Object.assign(wie ?? {}, { signal, cache: 'no-store' }));
		const passende = [...unsere].filter((a) => a.pfad === url.pathname);
		const dieser = passende.find((a) => !a.signal.aborted) ?? passende[0];
		if (!dieser) return seite_holen(url, mit);
		unsere.delete(dieser);
		return nachgeladen(url, behutsam_holen(mit, { ...dieser, seite: adresse(url) }));
	};
	return holen;
}

/** So oft höchstens, wenn das Frische nicht zu sehen ist. */
const ANLAEUFE = 3;
/** Das Nachladen, das zuletzt begann. */
let juengstes: Promise<boolean>;
const abgebrochen = (s?: AbortSignal) => new Promise<false>((ja) => s?.addEventListener('abort', () => ja(false), { once: true }));

/**
 * Wartet, solange jemand die Seite wechselt, aber nicht ewig: Auch das hängt vielleicht. Sonst fragte es nach der Seite, die er
 * gerade verlässt. Hat er sie eben gelöscht, stünde „Das gibt es nicht mehr“ da, bis die andere kommt.
 */
async function angekommen(abbruch?: AbortSignal): Promise<void> {
	let uhr: ReturnType<typeof setTimeout> | undefined;
	const genug = Promise.race([abgebrochen(abbruch), new Promise<false>((ja) => (uhr = setTimeout(() => ja(false), HOECHSTENS_MS)))]);
	let [davor, weiter]: [unknown, boolean] = [null, !abbruch?.aborted];
	while (weiter && navigating.complete && navigating.complete !== davor) {
		davor = navigating.complete;
		weiter = await Promise.race([navigating.complete.then(() => true, () => true), genug]);
	}
	clearTimeout(uhr);
}

/**
 * `neu` ist das `invalidate` von SvelteKit. `true`: Es steht frisch da. Mit `abbruch` wartet niemand mehr.
 *
 * Beginnt währenddessen das nächste, schließt ein Schritt im Verlauf ein Blatt oder tippt jemand weiter, verwirft
 * SvelteKit das Ergebnis und meldet trotzdem, es sei fertig. Darum zählt, was zu sehen ist.
 */
export function still(neu: () => Promise<unknown>, abbruch?: AbortSignal): Promise<boolean> {
	// Ohne `untrack` hinge ein Effekt, der das aufruft, an den Daten der Seite und lüde sie ohne Ende.
	const dieses = untrack(async (): Promise<boolean> => {
		if (navigating.to) await angekommen(abbruch);
		const davor = page.data;
		for (let mal = 1; ; mal++) {
			const kam = await einmal(neu, abbruch);
			if (page.data === davor && navigating.to) await angekommen(abbruch);
			// Auch wer inzwischen auf einer anderen Seite ist, sieht dort etwas Neues.
			if (page.data !== davor) return true;
			if (!kam || mal >= ANLAEUFE) return kam;
			// Das nächste bringt mit, was hier gefehlt hat. Wird daraus nichts, fragt dieses selbst noch einmal.
			if (juengstes !== dieses && (await Promise.race([juengstes, abgebrochen(abbruch)]))) return true;
		}
	});
	return (juengstes = dieses);
}

/** So lange fragt SvelteKit vielleicht noch, nachdem hier niemand mehr wartet. */
const NACHZUEGLER_MS = 100;

/** `true` heißt hier nur, dass eine Antwort kam. */
async function einmal(neu: () => Promise<unknown>, abbruch?: AbortSignal): Promise<boolean> {
	if (abbruch?.aborted) return false;
	begleiten();
	return new Promise((sagen) => {
		const halt = new AbortController();
		const ende = (frisch: boolean) => {
			clearTimeout(uhr);
			abbruch?.removeEventListener('abort', aufgeben);
			unsere.delete(meiner);
			sagen(frisch);
		};
		const aufgeben = () => {
			const steht_noch_aus = unsere.has(meiner);
			halt.abort();
			ende(false);
			if (!steht_noch_aus) return;
			// SvelteKit fragt erst einen Augenblick nach dem Anstoß. Kennt der Abruf uns dann nicht mehr, ist er ungeschützt, und scheitert er, lädt SvelteKit die ganze Seite neu. Beim Start immer wieder von vorn.
			unsere.add(meiner);
			setTimeout(() => unsere.delete(meiner), NACHZUEGLER_MS);
		};
		const uhr = setTimeout(aufgeben, HOECHSTENS_MS);
		abbruch?.addEventListener('abort', aufgeben, { once: true });
		// Die Seite, nicht die Adresse oben: Ein Blatt darüber hat vielleicht seine eigene.
		const { pathname } = page.url ?? location;
		const meiner: Abruf = { pfad: `${pathname.replace(/\/$/, '')}/__data.json`, signal: halt.signal, gescheitert: () => ende(false) };
		unsere.add(meiner);
		neu().then(() => ende(true), () => ende(false));
	});
}
