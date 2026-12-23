/**
 * Eine Antwort, die lange braucht. Proxys geben auf, wenn eine Minute lang
 * nichts kommt (nginx: `proxy_read_timeout`). Deshalb geht der Kopf gleich
 * hinaus und alle paar Sekunden ein Leerzeichen, am Ende das JSON. Vor
 * einem JSON-Wert sind Leerzeichen erlaubt, der Empfänger merkt nichts.
 *
 * Der Status steht damit fest, bevor das Ergebnis da ist: Fachliche Fehler
 * kommen mit 200 und dem Feld `fehler`. Geht die Person, bricht `signal` ab.
 */
import { als_fachfehler } from './fehler';
import { fuers_log } from './log';

const LEBENSZEICHEN_MS = 10_000;

export function langsame_antwort(anfrage: Request, tun: (signal: AbortSignal) => Promise<object>, takt_ms = LEBENSZEICHEN_MS): Response {
	const weg = new AbortController();
	const abbrechen = () => weg.abort(new DOMException('Die Person ist gegangen.', 'AbortError'));
	if (anfrage.signal.aborted) abbrechen();
	anfrage.signal.addEventListener('abort', abbrechen, { once: true });
	const bytes = new TextEncoder();
	let uhr: ReturnType<typeof setInterval> | undefined;
	const koerper = new ReadableStream<Uint8Array>({
		async start(c) {
			c.enqueue(bytes.encode(' '));
			uhr = setInterval(() => c.enqueue(bytes.encode(' ')), takt_ms);
			let ergebnis: object;
			try {
				ergebnis = await tun(weg.signal);
			} catch (f) {
				const fach = als_fachfehler(f);
				if (!fach && !weg.signal.aborted) console.error(`Styr: ${new URL(anfrage.url).pathname}: ${fuers_log(f)}`);
				ergebnis = { fehler: fach?.message ?? 'Das hat nicht geklappt. Bitte noch einmal.' };
			}
			clearInterval(uhr);
			anfrage.signal.removeEventListener('abort', abbrechen);
			if (weg.signal.aborted) return;
			c.enqueue(bytes.encode(JSON.stringify(ergebnis)));
			c.close();
		},
		cancel() {
			clearInterval(uhr);
			abbrechen();
		}
	});
	return new Response(koerper, { headers: { 'content-type': 'application/json', 'cache-control': 'no-store', 'x-accel-buffering': 'no' } });
}
