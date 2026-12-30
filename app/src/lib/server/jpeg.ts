/**
 * JPEG lesen, verkleinern und als Baseline schreiben (2026-12-18), für
 * die Schrittfotos an der Waage (`/waage/v1/bild/schritt/…`).
 *
 * Die Waage dekodiert nur Baseline-JPEG und hat wenig Speicher, also
 * liefert Styr das Foto auf ihre Größe verkleinert und höchstens 150 kB
 * groß. Eine Bibliothek wie sharp brächte libvips als native Abhängigkeit
 * ins Abbild; für ein paar Fotos am Tag reicht dieser Codec in reinem
 * TypeScript.
 *
 * Gelesen wird Baseline und sequentiell (SOF0, SOF1) mit Huffman-Kodierung,
 * Graustufen und YCbCr in jeder Unterabtastung, mit Restart-Markern. Das
 * deckt ab, was Browser beim Verkleinern vor dem Hochladen schreiben
 * (lib/bild.ts, `canvas.toBlob('image/jpeg')`). Progressive Bilder,
 * CMYK und arithmetische Kodierung lehnt `jpeg_lesen()` mit
 * `JpegFehler` ab. Geschrieben wird immer Baseline, YCbCr 4:2:0, mit den
 * Standardtabellen aus Anhang K der Norm.
 */

export class JpegFehler extends Error {}

export type Rgb = { breite: number; hoehe: number; daten: Uint8Array };

/** Zickzack-Reihenfolge: Index im Datenstrom → Stelle im 8×8-Block. */
const ZICKZACK = new Uint8Array([
	0, 1, 8, 16, 9, 2, 3, 10, 17, 24, 32, 25, 18, 11, 4, 5, 12, 19, 26, 33, 40, 48, 41, 34, 27, 20, 13, 6, 7, 14, 21,
	28, 35, 42, 49, 56, 57, 50, 43, 36, 29, 22, 15, 23, 30, 37, 44, 51, 58, 59, 52, 45, 38, 31, 39, 46, 53, 60, 61,
	54, 47, 55, 62, 63
]);

/** cos((2x+1)uπ/16) · C(u)/2 für die DCT in beide Richtungen. */
const KOS = (() => {
	const t = new Float64Array(64);
	for (let u = 0; u < 8; u++)
		for (let x = 0; x < 8; x++) t[u * 8 + x] = (u === 0 ? Math.SQRT1_2 : 1) * 0.5 * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
	return t;
})();

/* ------------------------------------------------------------------ */
/* Lesen                                                               */
/* ------------------------------------------------------------------ */

type Huffman = { maxcode: Int32Array; valptr: Int32Array; mincode: Int32Array; werte: Uint8Array };

function huffman_bauen(laengen: Uint8Array, werte: Uint8Array): Huffman {
	const maxcode = new Int32Array(17).fill(-1);
	const valptr = new Int32Array(17);
	const mincode = new Int32Array(17);
	let code = 0;
	let k = 0;
	for (let l = 1; l <= 16; l++) {
		const n = laengen[l - 1];
		valptr[l] = k;
		mincode[l] = code;
		code += n;
		k += n;
		maxcode[l] = n > 0 ? code - 1 : -1;
		code <<= 1;
	}
	return { maxcode, valptr, mincode, werte };
}

type Komponente = {
	id: number;
	h: number;
	v: number;
	tq: number;
	dc: number;
	ac: number;
	pred: number;
	/** Blöcke je Zeile und Spalte in der Ebene, auf ganze MCUs aufgerundet. */
	bx: number;
	by: number;
	ebene: Uint8Array;
};

export function jpeg_lesen(daten: Uint8Array): Rgb {
	if (daten[0] !== 0xff || daten[1] !== 0xd8) throw new JpegFehler('Kein JPEG.');
	const quant: (Uint16Array | undefined)[] = [];
	const dc_tab: (Huffman | undefined)[] = [];
	const ac_tab: (Huffman | undefined)[] = [];
	let komponenten: Komponente[] = [];
	let breite = 0;
	let hoehe = 0;
	let hmax = 1;
	let vmax = 1;
	let mcu_x = 0;
	let mcu_y = 0;
	let restart = 0;
	let pos = 2;
	let fertig = false;
	let durchgaenge = 0;

	const u16 = (p: number) => (daten[p] << 8) | daten[p + 1];

	while (pos < daten.length && !fertig) {
		if (daten[pos] !== 0xff) {
			pos++;
			continue;
		}
		const marke = daten[pos + 1];
		pos += 2;
		if (marke === 0xff || marke === 0x01 || (marke >= 0xd0 && marke <= 0xd7)) {
			if (marke === 0xff) pos--;
			continue;
		}
		if (marke === 0xd9) break;
		const laenge = u16(pos);
		const ende = pos + laenge;
		if (ende > daten.length) throw new JpegFehler('Das JPEG ist abgeschnitten.');
		let p = pos + 2;

		if (marke === 0xdb) {
			while (p < ende) {
				const pq = daten[p] >> 4;
				const tq = daten[p] & 15;
				p++;
				const t = new Uint16Array(64);
				for (let k = 0; k < 64; k++) {
					t[k] = pq ? u16(p) : daten[p];
					p += pq ? 2 : 1;
				}
				quant[tq] = t;
			}
		} else if (marke === 0xc4) {
			while (p < ende) {
				const tc = daten[p] >> 4;
				const th = daten[p] & 15;
				const laengen = daten.subarray(p + 1, p + 17);
				let n = 0;
				for (const l of laengen) n += l;
				const werte = daten.slice(p + 17, p + 17 + n);
				(tc === 0 ? dc_tab : ac_tab)[th] = huffman_bauen(laengen.slice(), werte);
				p += 17 + n;
			}
		} else if (marke === 0xc0 || marke === 0xc1) {
			if (daten[p] !== 8) throw new JpegFehler('Nur 8 Bit je Kanal.');
			hoehe = u16(p + 1);
			breite = u16(p + 3);
			const n = daten[p + 5];
			if (!breite || !hoehe) throw new JpegFehler('Das JPEG hat keine Größe.');
			// Die Maße stehen nur im Kopf: 600 Bytes können 65 535 × 65 535 behaupten, und gerechnet würde jeder Punkt.
			if (breite * hoehe > 50_000_000) throw new JpegFehler('Das Foto ist zu groß.');
			if (n !== 1 && n !== 3) throw new JpegFehler('Nur Graustufen und YCbCr.');
			komponenten = [];
			for (let i = 0; i < n; i++) {
				const q = p + 6 + i * 3;
				komponenten.push({
					id: daten[q],
					h: daten[q + 1] >> 4 || 1,
					v: daten[q + 1] & 15 || 1,
					tq: daten[q + 2],
					dc: 0,
					ac: 0,
					pred: 0,
					bx: 0,
					by: 0,
					ebene: new Uint8Array(0)
				});
			}
			hmax = Math.max(...komponenten.map((k) => k.h));
			vmax = Math.max(...komponenten.map((k) => k.v));
			mcu_x = Math.ceil(breite / (8 * hmax));
			mcu_y = Math.ceil(hoehe / (8 * vmax));
			for (const k of komponenten) {
				k.bx = mcu_x * k.h;
				k.by = mcu_y * k.v;
				k.ebene = new Uint8Array(k.bx * 8 * k.by * 8);
			}
		} else if (marke >= 0xc2 && marke <= 0xcf && marke !== 0xc4 && marke !== 0xc8 && marke !== 0xcc) {
			throw new JpegFehler(marke === 0xc2 ? 'Progressive JPEGs gehen nicht.' : 'Diese JPEG-Art geht nicht.');
		} else if (marke === 0xdd) {
			restart = u16(p);
		} else if (marke === 0xda) {
			if (komponenten.length === 0) throw new JpegFehler('Scan vor dem Bildkopf.');
			const n = daten[p];
			// Jede Farbe steht in genau einem Durchgang. Sonst rechneten drei Megabyte leere Durchgänge einen Tag lang.
			if (n > komponenten.length || ++durchgaenge > komponenten.length) throw new JpegFehler('Das JPEG hat zu viele Durchgänge.');
			const im_scan: Komponente[] = [];
			for (let i = 0; i < n; i++) {
				const k = komponenten.find((x) => x.id === daten[p + 1 + i * 2]);
				if (!k) throw new JpegFehler('Unbekannte Komponente im Scan.');
				k.dc = daten[p + 2 + i * 2] >> 4;
				k.ac = daten[p + 2 + i * 2] & 15;
				im_scan.push(k);
			}
			pos = scan_lesen(daten, ende, im_scan, { breite, hoehe, hmax, vmax, mcu_x, mcu_y, restart, quant, dc_tab, ac_tab });
			continue;
		}
		pos = ende;
	}
	if (komponenten.length === 0) throw new JpegFehler('Kein Bild im JPEG.');
	return farben(komponenten, breite, hoehe, hmax, vmax);
}

type ScanAngaben = {
	breite: number;
	hoehe: number;
	hmax: number;
	vmax: number;
	mcu_x: number;
	mcu_y: number;
	restart: number;
	quant: (Uint16Array | undefined)[];
	dc_tab: (Huffman | undefined)[];
	ac_tab: (Huffman | undefined)[];
};

/** Liest einen Scan ab `pos`. Gibt die Stelle nach den Daten zurück (vor dem nächsten Marker). */
function scan_lesen(daten: Uint8Array, start: number, ks: Komponente[], a: ScanAngaben): number {
	let pos = start;
	let puffer = 0;
	let bits = 0;

	function bit(): number {
		if (bits === 0) {
			let b = daten[pos] ?? 0;
			if (b === 0xff) {
				const nach = daten[pos + 1];
				if (nach === 0x00) pos += 2;
				// Ein Marker: Ab hier kommen Nullen, wie bei libjpeg.
				else b = 0;
			} else pos++;
			puffer = b;
			bits = 8;
		}
		bits--;
		return (puffer >> bits) & 1;
	}
	function empfangen(s: number): number {
		let v = 0;
		for (let i = 0; i < s; i++) v = (v << 1) | bit();
		return v;
	}
	const erweitern = (v: number, s: number) => (s === 0 ? 0 : v < 1 << (s - 1) ? v - (1 << s) + 1 : v);
	function dekodieren(t: Huffman): number {
		let code = bit();
		for (let l = 1; l <= 16; l++) {
			if (code <= t.maxcode[l]) return t.werte[t.valptr[l] + code - t.mincode[l]];
			code = (code << 1) | bit();
		}
		throw new JpegFehler('Kaputte Huffman-Daten.');
	}

	const block = new Float64Array(64);
	const zeile = new Float64Array(64);
	function block_lesen(k: Komponente, bx: number, by: number) {
		const q = a.quant[k.tq];
		const dc = a.dc_tab[k.dc];
		const ac = a.ac_tab[k.ac];
		if (!q || !dc || !ac) throw new JpegFehler('Tabelle fehlt.');
		block.fill(0);
		const t = dekodieren(dc);
		k.pred += erweitern(empfangen(t), t);
		block[0] = k.pred * q[0];
		for (let i = 1; i < 64; ) {
			const rs = dekodieren(ac);
			const s = rs & 15;
			const r = rs >> 4;
			if (s === 0) {
				if (r !== 15) break;
				i += 16;
				continue;
			}
			i += r;
			if (i > 63) break;
			block[ZICKZACK[i]] = erweitern(empfangen(s), s) * q[i];
			i++;
		}
		// Inverse DCT, getrennt nach Zeilen und Spalten.
		for (let y = 0; y < 8; y++)
			for (let x = 0; x < 8; x++) {
				let s = 0;
				for (let u = 0; u < 8; u++) s += KOS[u * 8 + x] * block[y * 8 + u];
				zeile[y * 8 + x] = s;
			}
		const w = k.bx * 8;
		for (let x = 0; x < 8; x++)
			for (let y = 0; y < 8; y++) {
				let s = 0;
				for (let v = 0; v < 8; v++) s += KOS[v * 8 + y] * zeile[v * 8 + x];
				const wert = Math.round(s + 128);
				k.ebene[(by * 8 + y) * w + bx * 8 + x] = wert < 0 ? 0 : wert > 255 ? 255 : wert;
			}
	}

	function neu_ansetzen() {
		bits = 0;
		while (pos < daten.length - 1 && !(daten[pos] === 0xff && daten[pos + 1] >= 0xd0 && daten[pos + 1] <= 0xd7)) pos++;
		if (pos < daten.length - 1) pos += 2;
		for (const k of ks) k.pred = 0;
	}

	for (const k of ks) k.pred = 0;
	if (ks.length === 1) {
		// Nicht verschachtelt: Jeder Block ist eine MCU, nur so viele, wie das Bild braucht.
		const k = ks[0];
		const breit = Math.ceil(Math.ceil((a.breite * k.h) / a.hmax) / 8);
		const hoch = Math.ceil(Math.ceil((a.hoehe * k.v) / a.vmax) / 8);
		let n = 0;
		for (let by = 0; by < hoch; by++)
			for (let bx = 0; bx < breit; bx++) {
				if (a.restart && n > 0 && n % a.restart === 0) neu_ansetzen();
				block_lesen(k, bx, by);
				n++;
			}
	} else {
		let n = 0;
		for (let my = 0; my < a.mcu_y; my++)
			for (let mx = 0; mx < a.mcu_x; mx++) {
				if (a.restart && n > 0 && n % a.restart === 0) neu_ansetzen();
				for (const k of ks)
					for (let v = 0; v < k.v; v++) for (let h = 0; h < k.h; h++) block_lesen(k, mx * k.h + h, my * k.v + v);
				n++;
			}
	}
	// Bis zum nächsten Marker, der kein Restart ist.
	while (pos < daten.length - 1 && !(daten[pos] === 0xff && daten[pos + 1] !== 0 && !(daten[pos + 1] >= 0xd0 && daten[pos + 1] <= 0xd7)))
		pos++;
	return pos;
}

function farben(ks: Komponente[], breite: number, hoehe: number, hmax: number, vmax: number): Rgb {
	const aus = new Uint8Array(breite * hoehe * 3);
	const wert = (k: Komponente, x: number, y: number) =>
		k.ebene[Math.floor((y * k.v) / vmax) * k.bx * 8 + Math.floor((x * k.h) / hmax)];
	const klemmen = (x: number) => (x < 0 ? 0 : x > 255 ? 255 : Math.round(x));
	for (let y = 0; y < hoehe; y++)
		for (let x = 0; x < breite; x++) {
			const i = (y * breite + x) * 3;
			const Y = wert(ks[0], x, y);
			if (ks.length === 1) {
				aus[i] = aus[i + 1] = aus[i + 2] = Y;
				continue;
			}
			const cb = wert(ks[1], x, y) - 128;
			const cr = wert(ks[2], x, y) - 128;
			aus[i] = klemmen(Y + 1.402 * cr);
			aus[i + 1] = klemmen(Y - 0.344136 * cb - 0.714136 * cr);
			aus[i + 2] = klemmen(Y + 1.772 * cb);
		}
	return { breite, hoehe, daten: aus };
}

/* ------------------------------------------------------------------ */
/* Verkleinern                                                         */
/* ------------------------------------------------------------------ */

/**
 * Passt das Bild in `b` × `h`, ohne das Seitenverhältnis zu ändern und
 * ohne zu vergrößern. Jedes Zielpixel ist der Mittelwert der Fläche, die
 * es abdeckt.
 */
export function verkleinern(bild: Rgb, b: number, h: number): Rgb {
	const f = Math.min(1, b / bild.breite, h / bild.hoehe);
	if (f >= 1) return bild;
	const nb = Math.max(1, Math.round(bild.breite * f));
	const nh = Math.max(1, Math.round(bild.hoehe * f));
	const aus = new Uint8Array(nb * nh * 3);
	const sx = bild.breite / nb;
	const sy = bild.hoehe / nh;
	for (let y = 0; y < nh; y++) {
		const y0 = Math.floor(y * sy);
		const y1 = Math.max(y0 + 1, Math.floor((y + 1) * sy));
		for (let x = 0; x < nb; x++) {
			const x0 = Math.floor(x * sx);
			const x1 = Math.max(x0 + 1, Math.floor((x + 1) * sx));
			let r = 0;
			let g = 0;
			let bl = 0;
			for (let yy = y0; yy < y1; yy++) {
				let i = (yy * bild.breite + x0) * 3;
				for (let xx = x0; xx < x1; xx++, i += 3) {
					r += bild.daten[i];
					g += bild.daten[i + 1];
					bl += bild.daten[i + 2];
				}
			}
			const n = (y1 - y0) * (x1 - x0);
			const o = (y * nb + x) * 3;
			aus[o] = Math.round(r / n);
			aus[o + 1] = Math.round(g / n);
			aus[o + 2] = Math.round(bl / n);
		}
	}
	return { breite: nb, hoehe: nh, daten: aus };
}

/* ------------------------------------------------------------------ */
/* Schreiben                                                           */
/* ------------------------------------------------------------------ */

const LUMA = [
	16, 11, 10, 16, 24, 40, 51, 61, 12, 12, 14, 19, 26, 58, 60, 55, 14, 13, 16, 24, 40, 57, 69, 56, 14, 17, 22, 29,
	51, 87, 80, 62, 18, 22, 37, 56, 68, 109, 103, 77, 24, 35, 55, 64, 81, 104, 113, 92, 49, 64, 78, 87, 103, 121,
	120, 101, 72, 92, 95, 98, 112, 100, 103, 99
];
const CHROMA = [
	17, 18, 24, 47, 99, 99, 99, 99, 18, 21, 26, 66, 99, 99, 99, 99, 24, 26, 56, 99, 99, 99, 99, 99, 47, 66, 99, 99,
	99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99, 99,
	99, 99, 99, 99, 99, 99, 99, 99
];

// Huffman-Standardtabellen (Anhang K.3): Anzahl je Codelänge, dann die Werte.
const DC_LUMA_BITS = [0, 1, 5, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0, 0, 0];
const DC_CHROMA_BITS = [0, 3, 1, 1, 1, 1, 1, 1, 1, 1, 1, 0, 0, 0, 0, 0];
const DC_WERTE = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11];
const AC_LUMA_BITS = [0, 2, 1, 3, 3, 2, 4, 3, 5, 5, 4, 4, 0, 0, 1, 0x7d];
// prettier-ignore
const AC_LUMA_WERTE = [
	0x01, 0x02, 0x03, 0x00, 0x04, 0x11, 0x05, 0x12, 0x21, 0x31, 0x41, 0x06, 0x13, 0x51, 0x61, 0x07, 0x22, 0x71,
	0x14, 0x32, 0x81, 0x91, 0xa1, 0x08, 0x23, 0x42, 0xb1, 0xc1, 0x15, 0x52, 0xd1, 0xf0, 0x24, 0x33, 0x62, 0x72,
	0x82, 0x09, 0x0a, 0x16, 0x17, 0x18, 0x19, 0x1a, 0x25, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x34, 0x35, 0x36, 0x37,
	0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58, 0x59,
	0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a, 0x83,
	0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a, 0xa2, 0xa3,
	0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba, 0xc2, 0xc3,
	0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda, 0xe1, 0xe2,
	0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf1, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa
];
const AC_CHROMA_BITS = [0, 2, 1, 2, 4, 4, 3, 4, 7, 5, 4, 4, 0, 1, 2, 0x77];
// prettier-ignore
const AC_CHROMA_WERTE = [
	0x00, 0x01, 0x02, 0x03, 0x11, 0x04, 0x05, 0x21, 0x31, 0x06, 0x12, 0x41, 0x51, 0x07, 0x61, 0x71, 0x13, 0x22,
	0x32, 0x81, 0x08, 0x14, 0x42, 0x91, 0xa1, 0xb1, 0xc1, 0x09, 0x23, 0x33, 0x52, 0xf0, 0x15, 0x62, 0x72, 0xd1,
	0x0a, 0x16, 0x24, 0x34, 0xe1, 0x25, 0xf1, 0x17, 0x18, 0x19, 0x1a, 0x26, 0x27, 0x28, 0x29, 0x2a, 0x35, 0x36,
	0x37, 0x38, 0x39, 0x3a, 0x43, 0x44, 0x45, 0x46, 0x47, 0x48, 0x49, 0x4a, 0x53, 0x54, 0x55, 0x56, 0x57, 0x58,
	0x59, 0x5a, 0x63, 0x64, 0x65, 0x66, 0x67, 0x68, 0x69, 0x6a, 0x73, 0x74, 0x75, 0x76, 0x77, 0x78, 0x79, 0x7a,
	0x82, 0x83, 0x84, 0x85, 0x86, 0x87, 0x88, 0x89, 0x8a, 0x92, 0x93, 0x94, 0x95, 0x96, 0x97, 0x98, 0x99, 0x9a,
	0xa2, 0xa3, 0xa4, 0xa5, 0xa6, 0xa7, 0xa8, 0xa9, 0xaa, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xb9, 0xba,
	0xc2, 0xc3, 0xc4, 0xc5, 0xc6, 0xc7, 0xc8, 0xc9, 0xca, 0xd2, 0xd3, 0xd4, 0xd5, 0xd6, 0xd7, 0xd8, 0xd9, 0xda,
	0xe2, 0xe3, 0xe4, 0xe5, 0xe6, 0xe7, 0xe8, 0xe9, 0xea, 0xf2, 0xf3, 0xf4, 0xf5, 0xf6, 0xf7, 0xf8, 0xf9, 0xfa
];

/** Code und Länge je Symbol, kanonisch aus Anzahl je Länge und Werten. */
function kodes(bits: number[], werte: number[]): { code: Int32Array; laenge: Uint8Array } {
	const code = new Int32Array(256);
	const laenge = new Uint8Array(256);
	let c = 0;
	let k = 0;
	for (let l = 1; l <= 16; l++) {
		for (let i = 0; i < bits[l - 1]; i++) {
			code[werte[k]] = c;
			laenge[werte[k]] = l;
			c++;
			k++;
		}
		c <<= 1;
	}
	return { code, laenge };
}

const DC_LUMA = kodes(DC_LUMA_BITS, DC_WERTE);
const DC_CHROMA = kodes(DC_CHROMA_BITS, DC_WERTE);
const AC_LUMA = kodes(AC_LUMA_BITS, AC_LUMA_WERTE);
const AC_CHROMA = kodes(AC_CHROMA_BITS, AC_CHROMA_WERTE);

/** Nur für die Tests: Jede Tabelle hat so viele Werte, wie die Längen sagen, und jedes nötige Symbol. */
export function tabellen_pruefen(): boolean {
	const summe = (b: number[]) => b.reduce((a, x) => a + x, 0);
	if (summe(DC_LUMA_BITS) !== 12 || summe(DC_CHROMA_BITS) !== 12) return false;
	if (summe(AC_LUMA_BITS) !== AC_LUMA_WERTE.length || summe(AC_CHROMA_BITS) !== AC_CHROMA_WERTE.length) return false;
	for (const ac of [AC_LUMA, AC_CHROMA]) {
		if (!ac.laenge[0x00] || !ac.laenge[0xf0]) return false;
		for (let r = 0; r < 16; r++) for (let s = 1; s <= 10; s++) if (!ac.laenge[(r << 4) | s]) return false;
	}
	return true;
}

function tabelle(basis: number[], guete: number): Uint8Array {
	const skala = guete < 50 ? 5000 / guete : 200 - guete * 2;
	const t = new Uint8Array(64);
	// In Zickzack-Reihenfolge, so steht sie im DQT.
	for (let k = 0; k < 64; k++) t[k] = Math.min(255, Math.max(1, Math.floor((basis[ZICKZACK[k]] * skala + 50) / 100)));
	return t;
}

class Schreiber {
	teile: Uint8Array[] = [];
	puffer = new Uint8Array(1 << 16);
	n = 0;
	akku = 0;
	bits = 0;
	byte(b: number) {
		if (this.n === this.puffer.length) {
			this.teile.push(this.puffer);
			this.puffer = new Uint8Array(1 << 16);
			this.n = 0;
		}
		this.puffer[this.n++] = b;
	}
	wort(w: number) {
		this.byte(w >> 8);
		this.byte(w & 255);
	}
	schreiben(code: number, laenge: number) {
		for (let i = laenge - 1; i >= 0; i--) {
			this.akku = (this.akku << 1) | ((code >> i) & 1);
			if (++this.bits === 8) {
				this.byte(this.akku);
				if (this.akku === 0xff) this.byte(0);
				this.akku = 0;
				this.bits = 0;
			}
		}
	}
	auffuellen() {
		if (this.bits > 0) this.schreiben((1 << (8 - this.bits)) - 1, 8 - this.bits);
	}
	fertig(): Uint8Array {
		const groesse = this.teile.length * this.puffer.length + this.n;
		const aus = new Uint8Array(groesse);
		let o = 0;
		for (const t of this.teile) {
			aus.set(t, o);
			o += t.length;
		}
		aus.set(this.puffer.subarray(0, this.n), o);
		return aus;
	}
}

/** Kategorie (Anzahl Bits) eines Werts. */
const kategorie = (v: number) => (v === 0 ? 0 : 32 - Math.clz32(Math.abs(v)));

/** Baseline-JPEG, YCbCr 4:2:0, `guete` 1 bis 100 wie bei libjpeg. */
export function jpeg_schreiben(bild: Rgb, guete = 80): Uint8Array {
	const { breite, hoehe, daten } = bild;
	const q_luma = tabelle(LUMA, guete);
	const q_chroma = tabelle(CHROMA, guete);
	const s = new Schreiber();

	s.wort(0xffd8);
	// APP0 JFIF 1.1, ohne Vorschaubild.
	s.wort(0xffe0);
	s.wort(16);
	for (const b of [0x4a, 0x46, 0x49, 0x46, 0, 1, 1, 0, 0, 1, 0, 1, 0, 0]) s.byte(b);
	for (const [nr, t] of [
		[0, q_luma],
		[1, q_chroma]
	] as const) {
		s.wort(0xffdb);
		s.wort(67);
		s.byte(nr);
		for (const x of t) s.byte(x);
	}
	s.wort(0xffc0);
	s.wort(17);
	s.byte(8);
	s.wort(hoehe);
	s.wort(breite);
	s.byte(3);
	for (const [id, hv, tq] of [
		[1, 0x22, 0],
		[2, 0x11, 1],
		[3, 0x11, 1]
	])
		s.byte(id), s.byte(hv), s.byte(tq);
	for (const [klasse, bits, werte] of [
		[0x00, DC_LUMA_BITS, DC_WERTE],
		[0x10, AC_LUMA_BITS, AC_LUMA_WERTE],
		[0x01, DC_CHROMA_BITS, DC_WERTE],
		[0x11, AC_CHROMA_BITS, AC_CHROMA_WERTE]
	] as const) {
		s.wort(0xffc4);
		s.wort(3 + 16 + werte.length);
		s.byte(klasse);
		for (const b of bits) s.byte(b);
		for (const w of werte) s.byte(w);
	}
	s.wort(0xffda);
	s.wort(12);
	s.byte(3);
	for (const [id, tab] of [
		[1, 0x00],
		[2, 0x11],
		[3, 0x11]
	])
		s.byte(id), s.byte(tab);
	s.byte(0);
	s.byte(63);
	s.byte(0);

	// Y, Cb, Cr eines Pixels, am Rand wiederholt.
	const pixel = (x: number, y: number) => {
		const i = (Math.min(y, hoehe - 1) * breite + Math.min(x, breite - 1)) * 3;
		return [daten[i], daten[i + 1], daten[i + 2]];
	};
	const roh = new Float64Array(64);
	const zeile = new Float64Array(64);
	const vorher = [0, 0, 0];

	function block(nr: number, q: Uint8Array, dc: typeof DC_LUMA, ac: typeof AC_LUMA) {
		// Vorwärts-DCT, getrennt nach Zeilen und Spalten.
		for (let y = 0; y < 8; y++)
			for (let u = 0; u < 8; u++) {
				let t = 0;
				for (let x = 0; x < 8; x++) t += KOS[u * 8 + x] * roh[y * 8 + x];
				zeile[y * 8 + u] = t;
			}
		const koeff = new Int32Array(64);
		for (let u = 0; u < 8; u++)
			for (let v = 0; v < 8; v++) {
				let t = 0;
				for (let y = 0; y < 8; y++) t += KOS[v * 8 + y] * zeile[y * 8 + u];
				koeff[v * 8 + u] = Math.round(t);
			}
		const zz = new Int32Array(64);
		for (let k = 0; k < 64; k++) zz[k] = Math.round(koeff[ZICKZACK[k]] / q[k]);

		const diff = zz[0] - vorher[nr];
		vorher[nr] = zz[0];
		const kd = kategorie(diff);
		s.schreiben(dc.code[kd], dc.laenge[kd]);
		if (kd) s.schreiben(diff < 0 ? diff - 1 + (1 << kd) : diff, kd);

		let null_lauf = 0;
		for (let k = 1; k < 64; k++) {
			const w = zz[k];
			if (w === 0) {
				null_lauf++;
				continue;
			}
			while (null_lauf > 15) {
				s.schreiben(ac.code[0xf0], ac.laenge[0xf0]);
				null_lauf -= 16;
			}
			const ka = Math.min(kategorie(w), 10);
			const sym = (null_lauf << 4) | ka;
			s.schreiben(ac.code[sym], ac.laenge[sym]);
			s.schreiben(w < 0 ? w - 1 + (1 << ka) : w, ka);
			null_lauf = 0;
		}
		if (null_lauf > 0) s.schreiben(ac.code[0x00], ac.laenge[0x00]);
	}

	const ycc = (r: number, g: number, b: number) => [
		0.299 * r + 0.587 * g + 0.114 * b,
		-0.168736 * r - 0.331264 * g + 0.5 * b + 128,
		0.5 * r - 0.418688 * g - 0.081312 * b + 128
	];

	for (let my = 0; my < hoehe; my += 16)
		for (let mx = 0; mx < breite; mx += 16) {
			const cb = new Float64Array(64);
			const cr = new Float64Array(64);
			for (let by = 0; by < 2; by++)
				for (let bx = 0; bx < 2; bx++) {
					for (let y = 0; y < 8; y++)
						for (let x = 0; x < 8; x++) {
							const px = mx + bx * 8 + x;
							const py = my + by * 8 + y;
							const [r, g, b] = pixel(px, py);
							const [Y, u, v] = ycc(r, g, b);
							roh[y * 8 + x] = Y - 128;
							const ci = (by * 4 + (y >> 1)) * 8 + bx * 4 + (x >> 1);
							cb[ci] += u / 4;
							cr[ci] += v / 4;
						}
					block(0, q_luma, DC_LUMA, AC_LUMA);
				}
			for (let i = 0; i < 64; i++) roh[i] = cb[i] - 128;
			block(1, q_chroma, DC_CHROMA, AC_CHROMA);
			for (let i = 0; i < 64; i++) roh[i] = cr[i] - 128;
			block(2, q_chroma, DC_CHROMA, AC_CHROMA);
		}
	s.auffuellen();
	s.wort(0xffd9);
	return s.fertig();
}

/**
 * Für die Waage: verkleinert auf höchstens `b` × `h` und schreibt so
 * gut, wie es in `hoechstens` Bytes passt. null, wenn nicht einmal die
 * schlechteste Stufe passt.
 */
export function fuer_geraet(jpeg: Uint8Array, b: number, h: number, hoechstens = 150 * 1024): Uint8Array | null {
	const klein = verkleinern(jpeg_lesen(jpeg), b, h);
	for (const guete of [82, 72, 62, 50, 38, 25]) {
		const aus = jpeg_schreiben(klein, guete);
		if (aus.byteLength <= hoechstens) return aus;
	}
	return null;
}
