/**
 * GS1 Digital Link und GS1-Elementfolgen lesen (2026-12-06, styr-intern #79).
 *
 * Derselbe Inhalt kommt in zwei Schreibweisen:
 *
 *     https://example.com/01/09520123456788/10/ABC1?17=180426   Digital Link (QR, Data Matrix)
 *     (01)09520123456788(17)180426(10)ABC1                      Elementfolge (GS1 DataMatrix, DataBar, GS1-128)
 *
 * Im Code steht die Elementfolge ohne Klammern; Felder variabler Länge
 * enden mit dem Steuerzeichen GS (ASCII 29), das ein Scanner im
 * Tastaturmodus je nach Einstellung als Ersatzzeichen schickt (styr-intern #78).
 *
 * Gebucht wird auf die **GTIN**. Seit 2026-12-18 (styr-intern #80, #81) zählen auch
 * Datum, Los und Seriennummer: `charge_lesen()` macht daraus die Merkmale
 * einer Charge im Vorrat. Seit 2026-12-18 (styr-intern #83) auch Gewicht, Volumen und
 * Stückzahl: `menge_aus_code()`. Der Preis (392n) wird zerlegt und
 * überlesen.
 *
 * Styr ruft die Adresse nie auf: Sie zeigt auf den Hersteller, ein Abruf
 * verriete die Adresse des Servers und über die Seriennummer die
 * einzelne Packung. Gelesen wird nur der Text.
 *
 * Geprüft gegen GS1 Digital Link URI Syntax 1.7.0 und das GS1 Barcode
 * Syntax Dictionary (Stand 2026-12-06, aus styr-intern #79).
 */

/** Ersatzzeichen für GS, die Styr annimmt (Scanner-Einstellung, siehe docs/scanstation.md). */
export const GS = '\x1d';
export const GS_ERSATZ = [GS, '~'];

/** Kennung, die ein Scanner voranstellen kann: ]d2 GS1 DataMatrix, ]Q3 GS1 QR, ]C1 GS1-128, ]e0 DataBar. */
const GS1_KENNUNGEN = [']d2', ']Q3', ']C1', ']e0'];

export type Gs1 = {
	/** 14 Stellen mit gültiger Prüfziffer. */
	gtin: string;
	art: 'digital_link' | 'elementfolge';
	/** Alle gelesenen Felder roh, Schlüssel ist die Feldkennung ("10", "17", "3103"). */
	felder: Record<string, string>;
};

export type Gs1Ergebnis =
	| { art: 'gs1'; gs1: Gs1 }
	/** Komprimierte Digital-Link-Adresse – erkannt, aber noch nicht entpackt. */
	| { art: 'komprimiert' }
	/** Aufgebaut wie GS1, aber kaputt (falsche Prüfziffer, falsche Reihenfolge). */
	| { art: 'kaputt' }
	| null;

/** Prüfziffer nach GS1 (mod 10, von rechts abwechselnd ×3 und ×1). */
export function gs1_pruefziffer_ok(ziffern: string): boolean {
	if (!/^\d{8,18}$/.test(ziffern)) return false;
	let summe = 0;
	const n = ziffern.length;
	for (let i = 0; i < n - 1; i++) {
		const stelle = n - 1 - i; // Abstand zur Prüfziffer
		summe += Number(ziffern[i]) * (stelle % 2 === 1 ? 3 : 1);
	}
	return (10 - (summe % 10)) % 10 === Number(ziffern[n - 1]);
}

/** 8, 12, 13 oder 14 Stellen mit gültiger Prüfziffer → 14 Stellen, sonst null. */
export function gtin14(ziffern: string): string | null {
	if (!/^(\d{8}|\d{12}|\d{13}|\d{14})$/.test(ziffern)) return null;
	if (!gs1_pruefziffer_ok(ziffern)) return null;
	return ziffern.padStart(14, '0');
}

/* ------------------------------------------------------------------ */
/* Feldkennungen                                                       */
/* ------------------------------------------------------------------ */

/** Wie viele Stellen die Feldkennung hat, aus den ersten zwei Ziffern. */
function ai_laenge(s: string): number | null {
	if (!/^\d{2}/.test(s)) return null;
	const zwei = s.slice(0, 2);
	if (
		['00', '01', '02', '03', '04', '10', '11', '12', '13', '15', '16', '17', '20', '21', '22', '30', '37'].includes(zwei) ||
		zwei[0] === '9'
	)
		return 2;
	if (['23', '24', '25', '40', '41', '42', '43', '71'].includes(zwei)) return 3;
	if (['31', '32', '33', '34', '35', '36', '39'].includes(zwei) || zwei[0] === '7' || zwei[0] === '8') return 4;
	return null;
}

/** Feste Länge der Daten, oder null für variable Länge (endet mit GS). */
function feste_laenge(ai: string): number | null {
	if (ai === '00') return 18;
	if (ai === '01' || ai === '02' || ai === '03') return 14;
	if (ai === '04') return 16;
	if (/^1[1-9]$/.test(ai)) return 6;
	if (ai === '20') return 2;
	if (/^3[1-6]\d\d$/.test(ai)) return 6;
	if (/^41\d$/.test(ai)) return 13;
	if (ai === '7003') return 10;
	if (ai === '7006' || ai === '8005') return 6;
	return null;
}

/** Höchstlänge variabler Felder, soweit Styr sie kennt; sonst 90 (die längsten im Standard). */
function hoechstens(ai: string): number {
	const t: Record<string, number> = { '10': 20, '21': 20, '22': 20, '30': 8, '37': 8, '8008': 12 };
	if (/^392\d$/.test(ai)) return 15;
	if (/^393\d$/.test(ai)) return 18;
	return t[ai] ?? 90;
}

/* ------------------------------------------------------------------ */
/* Elementfolge                                                        */
/* ------------------------------------------------------------------ */

/** "(01)09520123456788(10)ABC1" → Felder. */
function klammern_lesen(text: string): Record<string, string> | null {
	const felder: Record<string, string> = {};
	const re = /\((\d{2,4})\)([^(]*)/g;
	let rest = text;
	let m: RegExpExecArray | null;
	while ((m = re.exec(text))) {
		felder[m[1]] = m[2];
		rest = rest.replace(m[0], '');
	}
	return rest.trim() === '' && Object.keys(felder).length > 0 ? felder : null;
}

/** Elementfolge ohne Klammern, Felder variabler Länge enden mit GS (oder Ersatzzeichen). */
function folge_lesen(text: string): Record<string, string> | null {
	const felder: Record<string, string> = {};
	let i = 0;
	while (i < text.length) {
		if (GS_ERSATZ.includes(text[i])) {
			i++;
			continue;
		}
		const n = ai_laenge(text.slice(i));
		if (n === null) return null;
		const ai = text.slice(i, i + n);
		i += n;
		const fest = feste_laenge(ai);
		if (fest !== null) {
			const wert = text.slice(i, i + fest);
			if (wert.length !== fest) return null;
			felder[ai] = wert;
			i += fest;
			continue;
		}
		let ende = i;
		while (ende < text.length && !GS_ERSATZ.includes(text[ende]) && ende - i < hoechstens(ai)) ende++;
		felder[ai] = text.slice(i, ende);
		i = ende;
	}
	return Object.keys(felder).length > 0 ? felder : null;
}

/** Felder → Ergebnis mit GTIN, oder kaputt, wenn die GTIN nicht stimmt. */
function mit_gtin(felder: Record<string, string>, art: Gs1['art']): Gs1Ergebnis {
	const roh = felder['01'] ?? felder['02'];
	if (!roh) return { art: 'kaputt' };
	const g = gtin14(roh);
	return g ? { art: 'gs1', gs1: { gtin: g, art, felder } } : { art: 'kaputt' };
}

/* ------------------------------------------------------------------ */
/* Digital Link                                                        */
/* ------------------------------------------------------------------ */

/** Nach der GTIN im Pfad nur in dieser Reihenfolge (URI Syntax 1.7.0). */
const PFAD_REIHENFOLGE = ['22', '10', '21'];

function digital_link_lesen(text: string): Gs1Ergebnis {
	let url: URL;
	try {
		url = new URL(text);
	} catch {
		return null;
	}
	if (url.protocol !== 'https:' && url.protocol !== 'http:') return null;

	const teile = url.pathname.split('/').filter(Boolean);
	const dekodiert = (t: string) => {
		try {
			return decodeURIComponent(t);
		} catch {
			return t;
		}
	};
	// Erkannt am Aufbau /01/<Ziffern>, nicht am Hostnamen – jede Domain ist
	// erlaubt, auch mit Pfadteilen davor.
	const start = teile.findIndex((t, i) => t === '01' && /^\d{8,14}$/.test(teile[i + 1] ?? ''));
	if (start === -1) {
		const letzter = teile.at(-1) ?? '';
		return /^(eh|ex)[A-Za-z0-9_-]{8,}$/.test(letzter) ? { art: 'komprimiert' } : null;
	}

	const felder: Record<string, string> = { '01': teile[start + 1] };
	let rang = -1;
	for (let i = start + 2; i + 1 < teile.length; i += 2) {
		const ai = teile[i];
		const r = PFAD_REIHENFOLGE.indexOf(ai);
		if (r === -1 || r <= rang) return { art: 'kaputt' };
		rang = r;
		felder[ai] = dekodiert(teile[i + 1]);
	}

	// Alles andere hinter dem Fragezeichen, getrennt mit & oder ;. Fremde
	// Parameter (linkType, Werbung) überlesen, doppelt: der letzte gilt.
	const abfrage = new URLSearchParams(url.search.slice(1).replace(/;/g, '&'));
	for (const [k, v] of abfrage) if (/^\d{2,4}$/.test(k)) felder[k] = v;

	return mit_gtin(felder, 'digital_link');
}

/* ------------------------------------------------------------------ */
/* Einstieg                                                            */
/* ------------------------------------------------------------------ */

/**
 * Liest eine gescannte Zeichenkette als GS1, wenn sie danach aussieht.
 * Gibt null zurück für alles andere (gewöhnliche EAN, Webadresse ohne
 * /01/, Text) – das entscheidet dann lib/scan.ts.
 */
export function gs1_lesen(eingabe: string): Gs1Ergebnis {
	let text = eingabe.trim();
	let kennung_gs1 = false;
	const kennung = text.match(/^\][A-Za-z]\d/)?.[0];
	if (kennung) {
		kennung_gs1 = GS1_KENNUNGEN.includes(kennung);
		text = text.slice(3);
	}

	if (/^https?:\/\//i.test(text)) return digital_link_lesen(text);
	if (text.startsWith('(')) {
		const f = klammern_lesen(text);
		return f ? mit_gtin(f, 'elementfolge') : null;
	}

	// Eine nackte Ziffernfolge ist eine EAN, keine Elementfolge – außer der
	// Scanner sagt es (Kennung), ein GS steht darin, oder sie beginnt mit
	// (01) und einer gültigen GTIN und geht danach weiter.
	const hat_gs = GS_ERSATZ.some((z) => text.includes(z));
	const beginnt_mit_01 = /^01\d{14}./.test(text) && gs1_pruefziffer_ok(text.slice(2, 16));
	if (!(kennung_gs1 || hat_gs || beginnt_mit_01)) return null;
	const f = folge_lesen(text);
	return f ? mit_gtin(f, 'elementfolge') : { art: 'kaputt' };
}

/* ------------------------------------------------------------------ */
/* Charge (2026-12-18, styr-intern #80, #81)                                       */
/* ------------------------------------------------------------------ */

/** Was eine Packung über sich sagt. Datum als Tag `JJJJ-MM-TT`. */
export type ChargeAusCode = {
	haltbarBis: string | null;
	/** 15: mindestens haltbar bis, 17: zu verbrauchen bis. */
	datumArt: 'mhd' | 'verbrauch' | null;
	/** Tag 00 im Code: nur der Monat ist bekannt, das Datum ist sein letzter Tag. */
	nurMonat: boolean;
	los: string | null;
	serie: string | null;
};

/**
 * GS1-Datum JJMMTT → `JJJJ-MM-TT`. Das Jahrhundert nach der Regel des
 * GS1-Standards (General Specifications 7.12): Liegt das Jahr mehr als
 * 50 Jahre voraus, ist das vorige Jahrhundert gemeint, liegt es mehr als
 * 49 zurück, das nächste. Tag 00 heißt: letzter Tag des Monats.
 */
export function gs1_datum(roh: string, heute = new Date()): { tag: string; nurMonat: boolean } | null {
	const m = /^(\d\d)(\d\d)(\d\d)$/.exec(roh);
	if (!m) return null;
	const jj = Number(m[1]);
	const monat = Number(m[2]);
	let tag = Number(m[3]);
	if (monat < 1 || monat > 12) return null;
	const jetzt = heute.getFullYear();
	const diff = jj - (jetzt % 100);
	const jahrhundert = Math.floor(jetzt / 100) * 100 + (diff > 50 ? -100 : diff < -49 ? 100 : 0);
	const jahr = jahrhundert + jj;
	const letzter = new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
	const nurMonat = tag === 0;
	if (nurMonat) tag = letzter;
	if (tag > letzter) return null;
	const zwei = (n: number) => String(n).padStart(2, '0');
	return { tag: `${jahr}-${zwei(monat)}-${zwei(tag)}`, nurMonat };
}

/** Los und Seriennummer: höchstens 20 Zeichen, druckbar. */
const kennzeichen = (w: string | undefined) => {
	const t = (w ?? '').trim();
	return t && t.length <= 20 && !/[\x00-\x1f]/.test(t) ? t : null;
};

/**
 * Datum, Los und Seriennummer aus den Feldern eines GS1-Codes. Stehen
 * beide Daten darin, gilt das Verbrauchsdatum (17) – es ist das strengere.
 * Ein unlesbares Datum fällt weg, statt den Scan scheitern zu lassen.
 * Null, wenn nichts davon im Code steht.
 */
export function charge_lesen(felder: Record<string, string>, heute = new Date()): ChargeAusCode | null {
	const verbrauch = felder['17'] ? gs1_datum(felder['17'], heute) : null;
	const mhd = !verbrauch && felder['15'] ? gs1_datum(felder['15'], heute) : null;
	const datum = verbrauch ?? mhd;
	const c: ChargeAusCode = {
		haltbarBis: datum?.tag ?? null,
		datumArt: verbrauch ? 'verbrauch' : mhd ? 'mhd' : null,
		nurMonat: datum?.nurMonat ?? false,
		los: kennzeichen(felder['10']),
		serie: kennzeichen(felder['21'])
	};
	return c.haltbarBis || c.los || c.serie ? c : null;
}

/* ------------------------------------------------------------------ */
/* Gewicht, Volumen, Stückzahl (2026-12-18, styr-intern #83)                       */
/* ------------------------------------------------------------------ */

/** Was ein Code über die Menge seiner Packung sagt. */
export type MengeAusCode = {
	/** Nettogewicht (310n) in kg oder Nettovolumen (315n) in l. */
	inhalt: { menge: number; einheit: 'kg' | 'l' } | null;
	/** Feld 30: so viele Stück stecken in der Packung. */
	stueck: number | null;
};

/**
 * 310n und 315n: sechs Ziffern, die letzte Ziffer der Kennung sagt, wie
 * viele davon hinter dem Komma stehen. `3103=000195` sind 0,195 kg.
 * Null bei unlesbarem Wert oder null Gramm.
 */
function mass_lesen(felder: Record<string, string>, stamm: '310' | '315'): number | null {
	for (let n = 0; n <= 5; n++) {
		const w = felder[`${stamm}${n}`];
		if (w === undefined) continue;
		if (!/^\d{6}$/.test(w)) return null;
		const zahl = Number(w) / 10 ** n;
		return zahl > 0 ? zahl : null;
	}
	return null;
}

/**
 * Gewicht, Volumen und Stückzahl aus den Feldern eines GS1-Codes. Steht
 * beides darin, gilt das Gewicht (Fleisch, Käse); der Preis (392n) zählt
 * nie. Null, wenn nichts davon im Code steht.
 */
export function menge_aus_code(felder: Record<string, string>): MengeAusCode | null {
	const kg = mass_lesen(felder, '310');
	const l = kg === null ? mass_lesen(felder, '315') : null;
	const roh = felder['30'];
	const stueck = roh && /^\d{1,8}$/.test(roh) && Number(roh) > 0 ? Number(roh) : null;
	const inhalt = kg !== null ? { menge: kg, einheit: 'kg' as const } : l !== null ? { menge: l, einheit: 'l' as const } : null;
	return inhalt || stueck ? { inhalt, stueck } : null;
}
