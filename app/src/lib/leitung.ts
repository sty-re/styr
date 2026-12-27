/**
 * Die offene Leitung zum Server (`/live`). Sie sagt Bescheid, wenn etwas
 * anders ist, und kommt von selbst wieder (aus Kvit, 2026-12-27):
 *
 * - Antwortet der Server mit einem Fehler, etwa beim Neustart oder vom Proxy
 *   davor, gibt der Browser eine `EventSource` für immer auf. Styr fragt
 *   dann alle paar Sekunden nach und verbindet neu.
 * - Friert iOS die App im Hintergrund ein oder wechselt das Netz, ist die
 *   Leitung tot, ohne dass es jemand sagt. Deshalb schickt der Server alle
 *   25 Sekunden ein Lebenszeichen; bleibt es aus, wird neu verbunden.
 * - Hängt die Verbindung, etwa weil das VPN aus ist, kommt nicht einmal ein
 *   Fehler. Sie gilt deshalb erst als offen, wenn der Server sich meldet.
 * - Im Hintergrund sieht niemand zu. Nach kurzer Schonzeit ruht alles: keine
 *   Leitung, keine Uhr, keine Nachfragen. Kommt die App nach vorn, verbindet
 *   sie sich neu.
 *
 * Weiß nichts von der App darum herum. Wer zuhört, steht in lib/live.ts.
 */

/** Ohne Lebenszeichen so lange, gilt die Leitung als tot. */
const STILLE_MS = 60_000;
/** So lange braucht das nächste Lebenszeichen höchstens. Fehlt es nach einem kurzen Blick woandershin, wird gleich neu verbunden. */
const PULS_MS = 30_000;
const NOCHMAL_MS = 3000;
/** So lange darf sie weg sein, bevor es dasteht: Kommt die App aus dem Hintergrund, verbindet sie sich neu, und das Schild blitzte sonst jedes Mal kurz auf. */
const WACKLER_MS = 5000;
/** `stand` kommt gleich nach dem Verbinden. Fehlt er so lange, kennt der Server ihn nicht. */
const OHNE_STAND_MS = 1500;
/** So lange bleibt sie im Hintergrund noch stehen. Wer nur kurz in die Mitteilungen sieht, braucht keine neue. */
const SCHONZEIT_MS = 3000;

type Regeln = {
	adresse: string;
	/** Diese Ereignisse kommen an. */
	arten: readonly string[];
	ereignis: (art: string) => void;
	/** Sie steht neu. `stand`: Wann sich beim Server was zuletzt geändert hat. */
	verbunden: (stand: Record<string, number>) => void;
	/** Jedes Lebenszeichen. */
	puls?: () => void;
	/** `false`, wenn sie eine Weile weg ist. */
	steht: (ja: boolean) => void;
	/** Die Sitzung ist vorbei. */
	abgemeldet: () => void;
};

/** Aus `onMount`. Gibt das Aufräumen zurück. */
export function leitung({ adresse, arten, ereignis, verbunden, puls, steht, abgemeldet }: Regeln): () => void {
	if (typeof EventSource === 'undefined') return () => {};
	let quelle: EventSource | undefined;
	let zuletzt = Date.now();
	let takt: ReturnType<typeof setInterval> | undefined;
	let nochmal: ReturnType<typeof setTimeout> | undefined;
	let ausfall: ReturnType<typeof setTimeout> | undefined;
	let schonzeit: ReturnType<typeof setTimeout> | undefined;
	/** Die laufende Nachfrage. Wer neu verbindet, hält sie an: Zwei nebeneinander ersetzten sonst die heile Leitung. */
	let frage: AbortController | undefined;
	/** Im Hintergrund, nichts läuft. */
	let ruht = false;

	function kommt_wieder() {
		clearTimeout(ausfall);
		ausfall = undefined;
		steht(true);
	}
	const wackelt = () => (ausfall ??= setTimeout(() => steht(false), WACKLER_MS));

	function oeffnen() {
		clearTimeout(nochmal);
		frage?.abort();
		quelle?.close();
		const q = (quelle = new EventSource(adresse));
		zuletzt = Date.now();
		wackelt();
		const lebt = () => {
			zuletzt = Date.now();
			kommt_wieder();
		};
		q.addEventListener('puls', () => {
			lebt();
			puls?.();
		});
		// Eine Fassung vor dem 2026-12-27 schickt kein `stand`. Läuft sie nach dem Zurückspielen wieder, genügt, dass die Leitung offen ist.
		q.addEventListener('open', () => setTimeout(() => q === quelle && q.readyState === EventSource.OPEN && kommt_wieder(), OHNE_STAND_MS));
		q.addEventListener('stand', (e) => {
			lebt();
			verbunden(JSON.parse((e as MessageEvent<string>).data) as Record<string, number>);
		});
		for (const art of arten)
			q.addEventListener(art, () => {
				lebt();
				ereignis(art);
			});
		q.onerror = () => {
			if (q !== quelle) return;
			wackelt();
			if (q.readyState === EventSource.CLOSED) nochmal = setTimeout(() => void nachfragen(), NOCHMAL_MS);
		};
	}

	/** Ist der Server wieder da? Eine `EventSource` verrät nicht, warum sie zu ist. Eine Umleitung führt zur Anmeldung, dann ist die Sitzung vorbei. */
	async function nachfragen() {
		const halt = (frage = new AbortController());
		const zu_lang = setTimeout(() => halt.abort(), 10_000);
		const r = await fetch(adresse, { signal: halt.signal, cache: 'no-store', redirect: 'manual' }).catch(() => null);
		clearTimeout(zu_lang);
		// Inzwischen neu verbunden, oder die Seite ist weg.
		if (frage !== halt) return;
		halt.abort();
		if (r?.status === 200) oeffnen();
		else if (r?.type === 'opaqueredirect' || r?.status === 401) abgemeldet();
		else nochmal = setTimeout(() => void nachfragen(), NOCHMAL_MS);
	}

	function anfangen() {
		oeffnen();
		takt = setInterval(() => {
			if (document.visibilityState === 'visible' && Date.now() - zuletzt > STILLE_MS) oeffnen();
		}, 10_000);
	}
	function aufhoeren() {
		clearInterval(takt);
		clearTimeout(nochmal);
		clearTimeout(ausfall);
		ausfall = undefined;
		clearTimeout(schonzeit);
		frage?.abort();
		frage = undefined;
		quelle?.close();
		quelle = undefined;
	}

	if (document.visibilityState === 'hidden') ruht = true;
	else anfangen();
	let versteckt = 0;
	const sicht = () => {
		clearTimeout(schonzeit);
		if (document.visibilityState === 'hidden') {
			versteckt = Date.now();
			schonzeit = setTimeout(() => {
				ruht = true;
				aufhoeren();
			}, SCHONZEIT_MS);
			return;
		}
		// Nur kurz weg, und sie steht noch. Hielt iOS die App an, ehe die Schonzeit um war, sagt das nur die Uhr.
		const jetzt = Date.now();
		if (!ruht && jetzt - versteckt < SCHONZEIT_MS && jetzt - zuletzt < PULS_MS && quelle?.readyState === EventSource.OPEN) return;
		ruht = false;
		aufhoeren();
		// Die Wartezeit fürs Schild beginnt von vorn.
		steht(true);
		anfangen();
	};
	const netz = () => {
		if (!ruht) oeffnen();
	};
	document.addEventListener('visibilitychange', sicht);
	window.addEventListener('online', netz);
	return () => {
		aufhoeren();
		document.removeEventListener('visibilitychange', sicht);
		window.removeEventListener('online', netz);
	};
}
