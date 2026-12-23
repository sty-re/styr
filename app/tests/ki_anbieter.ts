/**
 * Ein nachgebauter Anbieter für die Tests: spricht wie Anthropic, OpenAI
 * oder ein kompatibler Server und schreibt mit, was ankam. Kein Test fragt
 * je einen echten.
 */
import { createServer, type IncomingHttpHeaders, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import type { KiKonfig, Lesekonfig } from '#lib/server/ki_konfig';

export type Angekommen = { weg: string; kopf: IncomingHttpHeaders; koerper: any; roh: Buffer };
type Tun = (a: Angekommen, r: ServerResponse) => void | Promise<void>;

export const SCHLUESSEL = 'sk-streng-geheim-123';

export async function anbieter_starten() {
	const angekommen: Angekommen[] = [];
	let abgebrochen = 0;
	let tun: Tun = (_, r) => void r.end();
	const server = createServer(async (a, r) => {
		const teile: Buffer[] = [];
		for await (const t of a) teile.push(t as Buffer);
		const roh = Buffer.concat(teile);
		let koerper: any = null;
		try {
			koerper = JSON.parse(roh.toString('utf8'));
		} catch {
			// Eine Aufnahme kommt als Formular.
		}
		const x = { weg: a.url!, kopf: a.headers, koerper, roh };
		angekommen.push(x);
		r.on('close', () => void (r.writableFinished || abgebrochen++));
		await tun(x, r);
	});
	await new Promise<void>((fertig) => server.listen(0, '127.0.0.1', fertig));
	const adresse = `http://127.0.0.1:${(server.address() as AddressInfo).port}/v1`;
	return {
		adresse,
		angekommen,
		abgebrochen: () => abgebrochen,
		/** Was er auf jede Anfrage tut, bis sich das wieder ändert. */
		macht: (wie: Tun) => void (tun = wie),
		leeren() {
			angekommen.length = 0;
			abgebrochen = 0;
		},
		konfig: (anbieter: Lesekonfig['anbieter'], o: Partial<Lesekonfig> = {}): KiKonfig => ({
			lesen: { anbieter, adresse, modell: 'pappe-1', schluessel: SCHLUESSEL, zeit_ms: 5000, ...o },
			sprache: { adresse, modell: 'whisper-1', schluessel: SCHLUESSEL, zeit_ms: 5000 }
		}),
		beenden: () => {
			server.closeAllConnections();
			return new Promise((fertig) => server.close(fertig));
		}
	};
}

export const json = (r: ServerResponse, daten: unknown, status = 200) => {
	r.writeHead(status, { 'content-type': 'application/json' });
	r.end(typeof daten === 'string' ? daten : JSON.stringify(daten));
};

type Ende = 'fertig' | 'zu_lang' | 'abgelehnt';
/** Eine Antwort in der Sprache des Anbieters, mit diesem Text. */
export const antworten: Record<Lesekonfig['anbieter'], (text: string, ende?: Ende) => object> = {
	claude: (text, ende = 'fertig') => ({
		id: 'msg_1',
		type: 'message',
		role: 'assistant',
		content: ende === 'abgelehnt' ? [] : [{ type: 'thinking', thinking: '', signature: 'x' }, { type: 'text', text }],
		stop_reason: { fertig: 'end_turn', zu_lang: 'max_tokens', abgelehnt: 'refusal' }[ende],
		usage: { input_tokens: 1200, output_tokens: 340 }
	}),
	openai: (text, ende = 'fertig') => ({
		id: 'resp_1',
		object: 'response',
		status: ende === 'zu_lang' ? 'incomplete' : 'completed',
		incomplete_details: ende === 'zu_lang' ? { reason: 'max_output_tokens' } : null,
		output: [
			{ type: 'reasoning', summary: [] },
			{ type: 'message', role: 'assistant', content: [ende === 'abgelehnt' ? { type: 'refusal', refusal: 'Nein.' } : { type: 'output_text', text }] }
		],
		usage: { input_tokens: 1200, output_tokens: 340 }
	}),
	kompatibel: (text, ende = 'fertig') => ({
		id: 'chat_1',
		object: 'chat.completion',
		choices: [{ index: 0, message: { role: 'assistant', content: ende === 'abgelehnt' ? null : text, refusal: ende === 'abgelehnt' ? 'Nein.' : null }, finish_reason: ende === 'zu_lang' ? 'length' : 'stop' }],
		usage: { prompt_tokens: 1200, completion_tokens: 340 }
	})
};

/** Was ein Modell auf eine Buchseite antwortet. */
export const PFANNKUCHEN = {
	ist_rezept: true,
	titel: 'Pfannkuchen',
	titel_fraglich: false,
	portionen: 2,
	portionen_fraglich: false,
	dauer_minuten: 40,
	quelle: 'Mein Kochbuch, Seite 84',
	hinweise: 'Schmecken auch kalt.',
	schritte: [
		{ abschnitt: 'Teig', text: 'Mehl, Eier und Milch verrühren.', fraglich: false },
		{ abschnitt: null, text: 'Den Teig 20 Minuten ruhen lassen.', fraglich: false },
		{ abschnitt: null, text: 'Bei mittlerer Hitze in Butter goldbraun backen.', fraglich: true }
	],
	zutaten: [
		{ zeile: '200 g Mehl', schritt: 1, fraglich: false },
		{ zeile: '3 Eier', schritt: 1, fraglich: false },
		{ zeile: '1/4 l Milch', schritt: 1, fraglich: true },
		{ zeile: '50 g Butter', schritt: 3, fraglich: false },
		{ zeile: 'Salz', schritt: null, fraglich: false }
	]
};
