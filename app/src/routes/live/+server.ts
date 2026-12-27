/**
 * Ereigniskanal für den Live-Abgleich (lib/server/live.ts).
 *
 * `GET /live` hält die Verbindung offen und schreibt je Änderung eine
 * Zeile `event: liste`. Alle 25 Sekunden kommt ein Kommentar, damit
 * weder `tailscale serve` noch das iPhone die stille Leitung für tot
 * halten. Angemeldet sein muss man wie überall (hooks.server.ts).
 */
import type { RequestHandler } from './$types';
import { gaeste } from '#lib/server/klopfen';
import { strom_registrieren, zuhoeren } from '#lib/server/live';

const HERZSCHLAG_MS = 25_000;

export const GET: RequestHandler = ({ request }) => {
	const kodierer = new TextEncoder();
	let aufraeumen = () => {};

	const strom = new ReadableStream<Uint8Array>({
		start(steuerung) {
			const schreiben = (text: string) => {
				try {
					steuerung.enqueue(kodierer.encode(text));
				} catch {
					aufraeumen();
				}
			};

			// Erst einmal sagen, dass die Leitung steht, und wie lange der
			// Browser nach einem Abriss warten soll, bevor er neu verbindet.
			schreiben('retry: 3000\n: verbunden\n\n');
			// Klopft es schon, erfährt es auch, wer die Seite erst jetzt öffnet.
			void gaeste().then((g) => g.length && schreiben('event: klopfen\ndata: {}\n\n'));

			const abmelden = zuhoeren((bereich) => schreiben(`event: ${bereich}\ndata: {}\n\n`));
			const herz = setInterval(() => schreiben(': herzschlag\n\n'), HERZSCHLAG_MS);
			herz.unref?.();
			let austragen = () => {};

			aufraeumen = () => {
				clearInterval(herz);
				abmelden();
				austragen();
				try {
					steuerung.close();
				} catch {
					// schon zu
				}
				aufraeumen = () => {};
			};
			austragen = strom_registrieren(() => aufraeumen());
			request.signal.addEventListener('abort', () => aufraeumen());
		},
		cancel() {
			aufraeumen();
		}
	});

	return new Response(strom, {
		headers: {
			'content-type': 'text/event-stream; charset=utf-8',
			'cache-control': 'no-cache, no-transform',
			connection: 'keep-alive',
			'x-accel-buffering': 'no'
		}
	});
};
