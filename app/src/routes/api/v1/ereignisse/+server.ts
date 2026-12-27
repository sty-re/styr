/**
 * GET /api/v1/ereignisse – Server-Sent Events über den gemeinsamen Bus in
 * `lib/server/live.ts` (kein zweiter Bus).
 *
 * Ereignistypen:
 * - `liste`, `vorrat`, `essensplan`, `rezepte`, `kochen` (`data: {}`)
 * - `bestand_unter_minimum` (`{ lebensmittel_id, name, menge, mindestmenge, einheit }`)
 * - `kochtimer_abgelaufen` (`{ rezept_id, rezept_titel, timer_id, schritt, text }`)
 * - `station_scan` (`{ station, lebensmittel_id, name, aktion, menge, einheit }`)
 *
 * Alle 25 Sekunden geht ein Kommentar (`: herzschlag`) über die Leitung.
 */
import type { RequestHandler } from './$types';
import { v1_zugang } from '#lib/server/api_v1';
import { strom_registrieren, zuhoeren_ereignisse } from '#lib/server/live';

const HERZSCHLAG_MS = 25_000;

export const GET: RequestHandler = ({ request, locals }) => {
	const zugang = v1_zugang(locals);
	if (!zugang.ok) return zugang.antwort;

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

			schreiben('retry: 3000\n: verbunden\n\n');

			const abmelden = zuhoeren_ereignisse((ereignis) => {
				// Die Küchenwaage meldet jedes Gewicht, eine Aufnahme jeden Handgriff; das gehört nicht in die Schnittstelle v1.
				// Und dass es klopft, geht nur die offenen Seiten etwas an.
				if (ereignis.art === 'waage' || ereignis.art === 'aufnahme' || ereignis.art === 'klopfen') return;
				schreiben(`event: ${ereignis.art}\ndata: ${JSON.stringify(ereignis.daten)}\n\n`);
			});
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
