// Auf iPhone und Mac steht Styr in San Francisco. Auf einem anderen Rechner
// gibt es die Schrift nicht, und sie darf dort auch nicht hin. Dann springt
// Inter ein (SIL OFL 1.1), die ihr am nächsten kommt: angemeldet unter den
// Namen, nach denen die App und der iPhone-Rahmen fragen. Am Mac bleibt es
// bei der Systemschrift.

const INTER = 'https://cdn.jsdelivr.net/npm/@fontsource-variable/inter@5.2.5/files/inter-latin-opsz-normal.woff2';
let daten;

/** @param {import('playwright-core').BrowserContext} kontext  mit `bypassCSP`, sonst lehnt Styr die Schrift ab */
export async function schrift_laden(kontext) {
	if (process.platform === 'darwin') return;
	daten ??= fetch(INTER).then(async (a) => {
		if (!a.ok) throw new Error(`Inter nicht geladen: ${a.status}`);
		return Buffer.from(await a.arrayBuffer()).toString('base64');
	});
	await kontext.addInitScript((base64) => {
		for (const name of ['SF Pro Text', 'SF Pro Rounded']) {
			const schrift = new FontFace(name, `url(data:font/woff2;base64,${base64})`, { weight: '100 900' });
			document.fonts.add(schrift);
			schrift.load();
		}
	}, await daten);
}
