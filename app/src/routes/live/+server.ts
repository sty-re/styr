/**
 * Ereigniskanal für den Live-Abgleich (lib/server/live.ts).
 *
 * `GET /live` hält die Verbindung offen und schreibt je Änderung eine
 * Zeile `event: liste`. Gleich zu Beginn sagt `event: stand`, wann sich was
 * zuletzt geändert hat. Alle 25 Sekunden kommt `event: puls`: Bleibt er aus,
 * ist die Leitung tot, auch wenn es niemand gesagt hat, etwa nachdem iOS die
 * App eingefroren hat (lib/leitung.ts). Ein Kommentar käme im Browser nicht an.
 * Angemeldet sein muss man wie überall (hooks.server.ts).
 */
import type { RequestHandler } from './$types';
import { gaeste } from '#lib/server/klopfen';
import { staende, strom_registrieren, zuhoeren } from '#lib/server/live';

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
			schreiben(`retry: 3000\nevent: stand\ndata: ${JSON.stringify(staende())}\n\n`);
			// Klopft es schon, erfährt es auch, wer die Seite erst jetzt öffnet. Ist die Datenbank gerade weg, eben nicht.
			void gaeste().then((g) => void (g.length && schreiben('event: klopfen\ndata: {}\n\n')), () => undefined);

			const abmelden = zuhoeren((bereich) => schreiben(`event: ${bereich}\ndata: {}\n\n`));
			const herz = setInterval(() => schreiben('event: puls\ndata: {}\n\n'), HERZSCHLAG_MS);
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
