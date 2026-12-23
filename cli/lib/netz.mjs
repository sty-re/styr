/** Anfragen an Styr. */
import { Abbruch, code_von, NETZ } from './fehler.mjs';

const GEDULD_MS = 60_000;
/** Ein Befehl kann dauern: Ein Rezept von Fotos zu lesen braucht auf eigener Hardware Minuten. */
export const BEFEHL_GEDULD_MS = 310_000;

/** Schickt JSON und gibt Status und Antwort zurück. Umleitungen folgt sie nicht: Der Schlüssel bleibt beim Ziel. */
export async function schicken(adresse, pfad, { schluessel, koerper, kopf = {}, signal, geduld = GEDULD_MS } = {}) {
	let r;
	try {
		r = await fetch(`${adresse}${pfad}`, {
			method: koerper === undefined ? 'GET' : 'POST',
			headers: {
				accept: 'application/json',
				...(schluessel ? { authorization: `Bearer ${schluessel}` } : {}),
				...(koerper === undefined ? {} : { 'content-type': 'application/json' }),
				...kopf
			},
			body: koerper === undefined ? undefined : JSON.stringify(koerper),
			redirect: 'manual',
			signal: signal ? AbortSignal.any([signal, AbortSignal.timeout(geduld)]) : AbortSignal.timeout(geduld)
		});
	} catch (f) {
		if (f?.name === 'AbortError') throw f;
		const grund = f?.name === 'TimeoutError' ? 'antwortet nicht' : `ist nicht erreichbar (${f?.cause?.code ?? f?.cause?.message ?? f.message})`;
		// Kein stiller Rückfall auf http: Wer das will, schreibt es hin.
		const tipp = adresse.startsWith('https://') ? ' Läuft Styr dort ohne Verschlüsselung, http:// ausschreiben.' : '';
		throw new Abbruch(`${adresse} ${grund}.${tipp}`, NETZ);
	}
	if (r.status >= 300 && r.status < 400) {
		const ziel = r.headers.get('location');
		throw new Abbruch(`${adresse} leitet um${ziel ? ` nach ${ziel}` : ''}. Bitte mit der richtigen Adresse anmelden: styr anmelden <adresse>`, NETZ);
	}
	const text = await r.text();
	if (!text) return { status: r.status, daten: null };
	try {
		return { status: r.status, daten: JSON.parse(text) };
	} catch {
		if (r.status === 413) throw new Abbruch('Das ist zu groß für diesen Server (BODY_SIZE_LIMIT, in der Compose-Datei 10M).');
		throw new Abbruch(`Unter ${adresse} antwortet kein Styr mit dieser Schnittstelle (HTTP ${r.status}).`, NETZ);
	}
}

/** Mit Schlüssel; alles außer 2xx wird zum `Abbruch`. */
export async function aufrufen({ adresse, schluessel }, pfad, koerper) {
	const { status, daten } = await schicken(adresse, pfad, { schluessel, koerper, geduld: koerper === undefined ? undefined : BEFEHL_GEDULD_MS });
	if (status >= 200 && status < 300) return daten;
	const { fehler, ...rest } = daten ?? {};
	const satz = fehler ?? daten?.message ?? `Styr antwortet mit HTTP ${status}.`;
	throw new Abbruch(status === 401 ? `${satz} Neu anmelden: styr anmelden ${adresse}` : satz, code_von(status), rest);
}
