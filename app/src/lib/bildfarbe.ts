/**
 * Der Farbton eines Fotos, für den Schein hinter dem Kochmodus
 * (2026-12-14). Gesucht ist die Farbe, die man sieht, nicht der
 * Durchschnitt: Der wäre bei fast jedem Foto braungrau. Kräftige Pixel
 * zählen deshalb mehr, fast weiße und fast schwarze kaum.
 *
 * Zurück kommen nur Ton und Sättigung. Die Helligkeit setzt das CSS fest,
 * damit die Schrift darauf bei jedem Foto lesbar bleibt.
 */
export type Farbton = { ton: number; saettigung: number };

export function farbton(pixel: ArrayLike<number>): Farbton | null {
	let x = 0;
	let y = 0;
	let gewicht = 0;
	for (let i = 0; i + 3 < pixel.length; i += 4) {
		if (pixel[i + 3] < 128) continue;
		const r = pixel[i] / 255;
		const g = pixel[i + 1] / 255;
		const b = pixel[i + 2] / 255;
		const hoch = Math.max(r, g, b);
		const spanne = hoch - Math.min(r, g, b);
		if (spanne < 0.08) continue;
		const sechstel = hoch === r ? ((g - b) / spanne + 6) % 6 : hoch === g ? (b - r) / spanne + 2 : (r - g) / spanne + 4;
		const w = spanne * spanne;
		x += Math.cos((sechstel * Math.PI) / 3) * w;
		y += Math.sin((sechstel * Math.PI) / 3) * w;
		gewicht += w;
	}
	if (gewicht === 0) return null;
	const einig = Math.hypot(x, y) / gewicht;
	const ton = (Math.round((Math.atan2(y, x) * 180) / Math.PI) + 360) % 360;
	return { ton, saettigung: Math.round(Math.min(1, einig) * 60) };
}

/** Lädt das Bild klein und liest seinen Farbton. Ohne Netz: `null`. */
export async function farbton_von(adresse: string): Promise<Farbton | null> {
	try {
		const bild = new Image();
		bild.src = adresse;
		await bild.decode();
		const flaeche = document.createElement('canvas');
		flaeche.width = flaeche.height = 24;
		const stift = flaeche.getContext('2d', { willReadFrequently: true });
		if (!stift) return null;
		stift.drawImage(bild, 0, 0, 24, 24);
		return farbton(stift.getImageData(0, 0, 24, 24).data);
	} catch {
		return null;
	}
}
