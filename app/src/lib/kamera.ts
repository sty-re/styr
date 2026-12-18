/**
 * Codes mit der iPhone-Kamera lesen (2026-12-06, styr-intern #76).
 *
 * Die Erkennung kommt aus dem Browser, wenn er sie hat
 * (`BarcodeDetector` mit allen nötigen Formaten), sonst aus der
 * Bibliothek `barcode-detector` – dieselbe Schnittstelle, darunter
 * zxing-cpp als WebAssembly. Beide werden erst geladen, wenn die Kamera
 * aufgeht; die Vorratsseite selbst bleibt so leicht wie vorher.
 *
 * **Keine fremde Adresse.** zxing-wasm holt seine `.wasm`-Datei ab Werk
 * von jsDelivr. Das hieße: Jedes Öffnen der Kamera meldet sich bei einem
 * fremden Dienst. Styr liefert die Datei deshalb selbst aus (Vite legt
 * sie als Asset ab) und biegt den Abruf mit `locateFile` dorthin um.
 *
 * Formate wie an der Station (styr-intern #87): EAN/UPC, Code 128 und GS1-128,
 * ITF-14 vom Umkarton, QR und Data Matrix für den Digital Link, DataBar
 * Expanded für Frischware. Was gelesen wurde, entscheidet wie an der
 * Station `code_lesen()` aus lib/scan.ts.
 */

export type Erkannt = { rawValue: string; format: string };
export type Erkenner = { detect(bild: ImageBitmapSource): Promise<Erkannt[]> };

const FORMATE = [
	'ean_13',
	'ean_8',
	'upc_a',
	'upc_e',
	'code_128',
	'itf',
	'qr_code',
	'data_matrix',
	'databar_expanded'
];
/** Ohne diese taugt die eingebaute Erkennung nicht; dann die Bibliothek. */
const PFLICHT = ['ean_13', 'code_128', 'qr_code', 'data_matrix'];

type DetectorKlasse = {
	new (o: { formats: string[] }): Erkenner;
	getSupportedFormats(): Promise<string[]>;
};

let laden: Promise<Erkenner> | null = null;

/** Lädt die Erkennung einmal je Seite. */
export function erkenner_laden(): Promise<Erkenner> {
	laden ??= (async () => {
		const eingebaut = (globalThis as { BarcodeDetector?: DetectorKlasse }).BarcodeDetector;
		if (eingebaut) {
			try {
				const da = await eingebaut.getSupportedFormats();
				if (PFLICHT.every((f) => da.includes(f))) return new eingebaut({ formats: FORMATE.filter((f) => da.includes(f)) });
			} catch {
				// Dann eben die Bibliothek.
			}
		}
		const [{ BarcodeDetector, prepareZXingModule }, { default: wasm }] = await Promise.all([
			import('barcode-detector/ponyfill'),
			import('zxing-wasm/reader/zxing_reader.wasm?url')
		]);
		await prepareZXingModule({
			overrides: { locateFile: (pfad: string, vorn: string) => (pfad.endsWith('.wasm') ? wasm : vorn + pfad) },
			fireImmediately: true
		});
		return new BarcodeDetector({ formats: FORMATE as never[] }) as unknown as Erkenner;
	})();
	laden.catch(() => (laden = null));
	return laden;
}

/** Ein Kamerabild für die Erkennung, die Rückkamera bevorzugt. */
export function kamera_oeffnen(): Promise<MediaStream> {
	return navigator.mediaDevices.getUserMedia({
		audio: false,
		video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } }
	});
}

/** Fehler beim Öffnen → Satz für die Anzeige. */
export function kamera_fehler(f: unknown): string {
	const name = (f as { name?: string } | null)?.name;
	if (name === 'NotAllowedError' || name === 'SecurityError')
		return 'Styr darf die Kamera nicht benutzen. Das lässt sich in den Einstellungen unter Safari › Kamera erlauben.';
	if (name === 'NotFoundError' || name === 'OverconstrainedError' || !navigator.mediaDevices)
		return 'Hier gibt es keine Kamera. Ein Foto geht trotzdem.';
	return 'Die Kamera ließ sich nicht öffnen. Ein Foto geht trotzdem.';
}
