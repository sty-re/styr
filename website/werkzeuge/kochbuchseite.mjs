// Eine Kochbuchseite zum Abfotografieren: das Rezept, mit dem der
// nachgebaute Anbieter antwortet (app/werkzeuge/ki-spielen.mjs), mit
// Flecken auf den drei Stellen, die er als schlecht lesbar meldet. Text und
// Gestaltung sind von uns.

const HTML = `<!DOCTYPE html><html lang="de"><meta charset="utf-8"><style>
	body { margin: 0; width: 1200px; height: 1600px; overflow: hidden; background: linear-gradient(115deg, #7a583c, #4d3423); }
	.seite { position: absolute; inset: 50px 60px; padding: 90px 85px; transform: rotate(-1.6deg); color: #2b2620; font: 32px/1.5 Georgia, serif;
		background: linear-gradient(90deg, #d9d0bd, #faf5ea 14%, #fbf7ee 70%, #efe8d8); box-shadow: 0 10px 40px #0008; }
	h1 { margin: 0 0 8px; font-size: 66px; font-weight: 600; }
	.unter { margin: 0 0 44px; font-style: italic; color: #77695a; }
	ul { columns: 2; margin: 0 0 44px; padding: 0; list-style: none; }
	li { margin-bottom: 12px; }
	ol { margin: 0; padding: 0; list-style: none; }
	ol li { margin-bottom: 26px; }
	b { color: #a2542f; }
	.fleck { position: relative; }
	.fleck::after { content: ''; position: absolute; left: -14px; top: -10px; width: 86px; height: 62px; border-radius: 48% 52% 44% 56%; background: #7c4a22c9; filter: blur(2px); }
	footer { position: absolute; right: 85px; bottom: 60px; }
</style>
<div class="seite">
	<h1>Apfelpfannkuchen</h1>
	<p class="unter">Für 4 Personen</p>
	<ul><li>250 g Mehl</li><li><span class="fleck">½ l</span> Milch</li><li>4 Eier</li><li>1 Prise Salz</li><li>3 Äpfel</li><li>60 g Butter</li><li>2 EL Zucker</li><li><span class="fleck">1 TL</span> Zimt</li></ul>
	<ol>
		<li><b>1</b> Mehl, Milch, Eier und Salz glatt rühren.</li>
		<li><b>2</b> Den Teig 20 Minuten ruhen lassen.</li>
		<li><b>3</b> Äpfel schälen und in dünne Spalten schneiden.</li>
		<li><b>4</b> Butter in der Pfanne schmelzen, Apfelspalten <span class="fleck">3 Minuten</span> bei mittlerer Hitze anbraten.</li>
		<li><b>5</b> Teig darübergießen und auf jeder Seite 4 Minuten goldbraun backen.</li>
		<li><b>6</b> Mit Zimt und Zucker bestreuen.</li>
	</ol>
	<footer>84</footer>
</div></html>`;

/**
 * @param {import('playwright-core').Browser} browser
 * @returns {Promise<Buffer>}  JPEG, 1200 × 1600 px
 */
export async function kochbuchseite(browser) {
	const s = await browser.newPage({ viewport: { width: 1200, height: 1600 } });
	try {
		await s.setContent(HTML);
		return await s.screenshot({ type: 'jpeg', quality: 85 });
	} finally {
		await s.close();
	}
}
