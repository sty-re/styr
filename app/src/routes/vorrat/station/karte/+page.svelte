<script lang="ts">
	/**
	 * Befehlskarte (styr-intern #67) und Prüfbogen (styr-intern #85) zum Ausdrucken
	 * (2026-12-06). Die Befehlskarte hängt laminiert neben dem Scanner;
	 * damit geht alles, ohne das Display anzufassen. Der Prüfbogen hat
	 * Codes, mit denen sich Scanner und Leser testen lassen – Belegung,
	 * GS, Doppellesung –, bevor es Packungen mit QR-Code im Laden gibt.
	 * Was in jedem Code steht, steht in lib/pruefbogen.ts.
	 *
	 * Drucken über ⌘P; die Leiste oben verschwindet dabei.
	 */
	import { BEFEHLE } from '#lib/scan';
	import { code128, ean13, type Strichbild } from '#lib/strichcode';
	import { CODEART_NAME, PRUEF_1D, PRUEF_GS1, type Pruefcode, type Pruefzeile } from '#lib/pruefbogen';
	import Strichcode from '#lib/components/Strichcode.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { pfad } from '#lib/pfad';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const befehle = Object.entries(BEFEHLE).map(([code, b]) => ({ code, text: b.text, bild: code128(code) }));

	/** 1D-Codes zeichnet der Browser selbst; QR und Data Matrix kommen fertig vom Server. */
	function strichbild(c: Pruefcode): Strichbild {
		if (c.art === 'ean13') return ean13(c.inhalt);
		return code128(c.gescannt, c.art === 'gs1_128');
	}

	/** Modulbreite der 2D-Codes: 0,5 mm liest jede Handykamera und jeder 2D-Scanner. */
	const MODUL_2D_MM = 0.5;
</script>

<svelte:head><title>Befehlskarte – Styr</title></svelte:head>

<div class="druck">
	<nav class="leiste">
		<a href={pfad('/vorrat/station')}><Symbol name="winkel-links" groesse="1.1em" />Station</a>
		<button type="button" onclick={() => print()}>Drucken</button>
	</nav>

	<section class="karte schild">
		<div class="titel"><span>Styr · {data.station ?? 'Scanstation'}</span><span>Befehlskarte</span></div>
		<div class="gitter">
			{#each befehle as b (b.code)}
				<div class="bc">
					<span>{b.text}</span>
					<Strichcode bild={b.bild} beschriftung="{b.text} ({b.code})" />
					<small>{b.code}</small>
				</div>
			{/each}
		</div>
		<p class="hinweis">„× 2/3/6“ gilt für den nächsten Scan und verfällt nach 15 Sekunden. „Rückgängig“ nimmt die letzte Buchung der Station zurück, höchstens 10 Minuten alt; zweimal gescannt auch die davor.</p>
	</section>

	<section class="pruef">
		<h1>Prüfbogen</h1>
		<p>Zum Einstellen des Scanners: Jeder Code muss an der Station das Erwartete auslösen. Die GTINs stammen aus dem Beispielbereich von GS1; ohne Testdaten fragt die Station bei ihnen nach dem Produkt, statt zu buchen.</p>
		{#snippet zeile(z: Pruefzeile)}
			<div class="zeile">
				<div class="text">
					<strong>{z.titel}</strong>
					<span>Erwartet: {z.erwartet}</span>
				</div>
				<div class="codes">
					{#each z.codes as c (c.art + c.inhalt)}
						<figure>
							{#if c.art === 'qr' || c.art === 'gs1_datamatrix'}
								{@const d = data.zweid[`${c.art}|${c.inhalt}`]}
								<div class="zweid" role="img" aria-label="{CODEART_NAME[c.art]}: {c.inhalt}" style="width: {d.module * MODUL_2D_MM}mm">
									{@html d.svg}
								</div>
							{:else}
								{@const b = strichbild(c)}
								<Strichcode bild={b} beschriftung="{CODEART_NAME[c.art]}: {c.inhalt}" modul_mm={b.module > 250 ? 0.25 : 0.33} hoehe_mm={12} />
							{/if}
							<figcaption><b>{CODEART_NAME[c.art]}</b> <code>{c.inhalt}</code></figcaption>
						</figure>
					{/each}
				</div>
			</div>
		{/snippet}
		<h2>Strichcodes (jeder Scanner)</h2>
		{#each PRUEF_1D as z (z.titel)}{@render zeile(z)}{/each}
		<h2>GS1: QR, Data Matrix, GS1-128 und EAN</h2>
		<p>Je Zeile steckt derselbe Inhalt in jedem Code. Einzeln testen: zwischen zwei Codes derselben Zeile mehr als zwei Sekunden warten, sonst zählt die Station sie als eine Packung. Genau das ist der zweite Test: QR und EAN derselben Zeile kurz nacheinander gescannt, bucht die Station einmal.</p>
		{#each PRUEF_GS1 as z (z.titel)}{@render zeile(z)}{/each}
	</section>
</div>

<style>
	.druck {
		background: #fff;
		color: #000;
		padding: var(--raum-4);
		min-height: 100dvh;
		max-width: 190mm;
		margin: 0 auto;
	}
	.leiste {
		display: flex;
		justify-content: space-between;
		margin-bottom: var(--raum-4);
	}
	.leiste a,
	.leiste button {
		color: #0b6274;
		background: none;
		border: none;
		font-size: 1rem;
		cursor: pointer;
		text-decoration: none;
	}
	.karte {
		border: 1px dashed #8e8e93;
		border-radius: 14px;
		padding: 16px 18px;
		break-inside: avoid;
	}
	.titel {
		display: flex;
		justify-content: space-between;
		font-weight: 700;
		font-size: 13px;
		margin-bottom: 12px;
	}
	.gitter {
		display: grid;
		grid-template-columns: repeat(3, 1fr);
		gap: 18px 14px;
	}
	.bc {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 4px;
		font-weight: 600;
		font-size: 13px;
	}
	.bc small {
		font-weight: 400;
		font-size: 9px;
		color: #555;
		letter-spacing: 0.1em;
	}
	.hinweis {
		font-size: 10px;
		color: #555;
		margin: 14px 0 0;
	}
	.pruef {
		margin-top: 12mm;
		break-before: page;
	}
	.pruef h1 {
		font-size: 18px;
		margin: 0 0 4px;
	}
	.pruef > p {
		font-size: 11px;
		color: #444;
	}
	.zeile {
		display: flex;
		flex-direction: column;
		gap: 6px;
		padding: 10px 0;
		border-top: 0.5px solid #ccc;
		break-inside: avoid;
	}
	.zeile .text {
		display: flex;
		flex-direction: column;
		font-size: 11px;
		gap: 2px;
	}
	.pruef h2 {
		font-size: 14px;
		margin: 14px 0 2px;
	}
	.codes {
		display: flex;
		flex-wrap: wrap;
		align-items: flex-end;
		gap: 10px 22px;
	}
	figure {
		margin: 0;
		display: flex;
		flex-direction: column;
		gap: 3px;
		max-width: 100%;
	}
	figcaption {
		font-size: 9px;
		color: #444;
		max-width: 62mm;
	}
	figcaption code {
		word-break: break-all;
	}
	/* Ruhezone: QR braucht vier Module rund herum, 2 mm deckt beides. */
	.zweid {
		padding: 2mm;
		background: #fff;
		box-sizing: content-box;
	}
	.zweid :global(svg) {
		display: block;
		width: 100%;
		height: auto;
	}
	@media print {
		.leiste {
			display: none;
		}
		.druck {
			padding: 0;
		}
	}
</style>
