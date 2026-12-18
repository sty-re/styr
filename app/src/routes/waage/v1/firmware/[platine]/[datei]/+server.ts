/**
 * Das Firmware-Abbild, `GET /waage/v1/firmware/testboard/1.0.1.bin`. Mit
 * `Range`, damit die Waage nach einem Abriss dort weiterlädt, wo sie war.
 * Styr komprimiert keine Antwort; das Tor darf es hier auch nicht, sonst
 * passen Größe und Bereiche nicht mehr (docs/waage.md).
 */
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';
import { firmware_abbild } from '#lib/server/waage_geraet';

/** "bytes=100-199", "bytes=100-", "bytes=-100" → [von, bis] einschließlich, oder null. */
function bereich_lesen(kopf: string, groesse: number): [number, number] | null {
	const m = /^bytes=(\d*)-(\d*)$/.exec(kopf.trim());
	if (!m || (m[1] === '' && m[2] === '')) return null;
	if (m[1] === '') {
		const n = Number(m[2]);
		return n > 0 ? [Math.max(0, groesse - n), groesse - 1] : null;
	}
	const von = Number(m[1]);
	const bis = m[2] === '' ? groesse - 1 : Math.min(Number(m[2]), groesse - 1);
	return von <= bis && von < groesse ? [von, bis] : null;
}

export const GET: RequestHandler = async ({ params, request }) => {
	const m = /^(\d{1,3}\.\d{1,3}\.\d{1,3})\.bin$/.exec(params.datei);
	const f = m ? await firmware_abbild(params.platine, m[1]) : null;
	if (!f) return json({ fehler: 'Diese Fassung hält Styr nicht bereit.' }, { status: 404 });
	const groesse = f.daten.byteLength;
	const koepfe = {
		'content-type': 'application/octet-stream',
		'accept-ranges': 'bytes',
		etag: `"${f.sha256}"`,
		'cache-control': 'no-store'
	};
	const range = request.headers.get('range');
	if (!range) {
		return new Response(new Uint8Array(f.daten), { headers: { ...koepfe, 'content-length': String(groesse) } });
	}
	const b = bereich_lesen(range, groesse);
	if (!b) return new Response(null, { status: 416, headers: { ...koepfe, 'content-range': `bytes */${groesse}` } });
	const [von, bis] = b;
	return new Response(new Uint8Array(f.daten.subarray(von, bis + 1)), {
		status: 206,
		headers: { ...koepfe, 'content-length': String(bis - von + 1), 'content-range': `bytes ${von}-${bis}/${groesse}` }
	});
};
