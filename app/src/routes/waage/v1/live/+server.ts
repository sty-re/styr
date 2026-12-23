/**
 * Der Kanal zur Waage (docs/waage.md). Anders als `/live` für Browser
 * trägt er den ganzen Stand als Ereignis `stand`: gleich beim Verbinden
 * und nach jeder Änderung (lib/server/waage.ts). Alle 20 Sekunden eine
 * Kommentarzeile, damit beide Seiten einen toten Kanal bemerken.
 */
import { error } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { strom_registrieren } from '#lib/server/live';
import { waage_verbinden } from '#lib/server/waage';

const HERZSCHLAG_MS = 20_000;

export const GET: RequestHandler = ({ request, locals }) => {
	const w = locals.waage;
	if (!w) error(401, 'Nicht gekoppelt.');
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
			const abmelden = waage_verbinden({ id: w.id, name: w.name }, schreiben);
			const herz = setInterval(() => schreiben(': da\n\n'), HERZSCHLAG_MS);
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
