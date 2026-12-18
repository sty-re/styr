/**
 * QR und GS1 DataMatrix für den Prüfbogen zeichnen (2026-12-06, styr-intern #85).
 *
 * Erzeuger ist bwip-js (MIT): Es kann beide, prüft die GS1-Elementfolge
 * nach dem Standard und schreibt SVG. Es läuft nur hier auf dem Server –
 * die Bibliothek ist groß, und gebraucht wird sie nur für eine Druckseite.
 * Im Browser kommt nur das fertige SVG an.
 *
 * 1D-Codes (EAN-13, Code 128, GS1-128) zeichnet weiter lib/strichcode.ts;
 * die sind mit der Barcode-Erkennung von macOS gegengelesen.
 */
import bwipjs from 'bwip-js/node';
import type { Codeart } from '#lib/pruefbogen';

export type Zweid = {
	/** Das SVG, wie bwip-js es schreibt; Größe legt die Seite fest. */
	svg: string;
	/** Module je Seite, für die Größe in Millimetern. */
	module: number;
};

/** bwip-js zeichnet bei `scale: 1` zwei Einheiten je Modul. */
const EINHEITEN_JE_MODUL = 2;

export function zweid_zeichnen(art: Extract<Codeart, 'qr' | 'gs1_datamatrix'>, inhalt: string): Zweid {
	// QR mit der Fehlerkorrektur M, dem Vorgabewert von bwip-js.
	const svg = bwipjs.toSVG({ bcid: art === 'qr' ? 'qrcode' : 'gs1datamatrix', text: inhalt, scale: 1 });
	const breite = Number(svg.match(/viewBox="0 0 (\d+) \d+"/)?.[1]);
	if (!breite) throw new Error('bwip-js: SVG ohne viewBox');
	return { svg, module: breite / EINHEITEN_JE_MODUL };
}
