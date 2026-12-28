<script lang="ts">
	/**
	 * Bogen „Ohne Strichcode“ (2026-12-07): ein Code 128 je Hauscode, mit
	 * Name und was ein Scan zählt. Laminiert neben den Scanner im HWR oder
	 * ausgeschnitten als Etikett auf Brotkasten, Eierkarton, Glas. Gebaut
	 * wie die Befehlskarte (vorrat/station/karte): Drucken über ⌘P, die
	 * Leiste oben verschwindet dabei.
	 */
	import { code128 } from '#lib/strichcode';
	import { menge_zeigen } from '#lib/menge';
	import Strichcode from '#lib/components/Strichcode.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { pfad } from '#lib/pfad';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();
	const codes = $derived(data.codes.map((c) => ({ ...c, bild: code128(c.code) })));
</script>

<svelte:head><title>Hauscodes – Styr</title></svelte:head>

<div class="druck">
	<nav class="leiste">
		<a href={pfad('/vorrat/codes')}><Symbol name="winkel-links" groesse="1.1em" />Codes</a>
		{#if codes.length > 0}<button type="button" onclick={() => print()}>Drucken</button>{/if}
	</nav>

	<section class="karte schild">
		<div class="titel"><span>Styr · Hauscodes</span><span>Ohne Strichcode</span></div>
		{#if codes.length === 0}
			<p class="leer">
				Noch keine Hauscodes. Anlegen geht auf der Vorratsseite: im Blatt einer Sache unter „Codes zum
				Scannen“ oder beim Eintragen ohne Code mit „Hauscode anlegen“.
			</p>
		{:else}
			<div class="gitter">
				{#each codes as c (c.id)}
					<div class="bc">
						<span>{c.bezeichnung ?? c.name}</span>
						<Strichcode bild={c.bild} beschriftung="{c.name} ({c.code})" />
						<small>{c.code}</small>
						<em>{menge_zeigen(c.menge, c.einheit)} je Scan</em>
					</div>
				{/each}
			</div>
			<p class="hinweis">Einräumen: „Einräumen“ von der Befehlskarte, dann den Code scannen. Entnehmen: einfach scannen. „× 2/3/6“ gilt auch hier.</p>
		{/if}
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
		display: inline-flex;
		align-items: center;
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
		gap: 22px 14px;
	}
	/* Jede Kachel ein Etikett zum Ausschneiden: gestrichelt umrandet. */
	.bc {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 4px;
		padding: 8px 4px;
		border: 0.5px dashed #c7c7cc;
		border-radius: 8px;
		font-weight: 600;
		font-size: 13px;
		break-inside: avoid;
		text-align: center;
	}
	.bc small {
		font-weight: 400;
		font-size: 9px;
		color: #555;
		letter-spacing: 0.1em;
	}
	.bc em {
		font-style: normal;
		font-weight: 400;
		font-size: 10px;
		color: #555;
	}
	.hinweis,
	.leer {
		font-size: 11px;
		color: #555;
		margin: 14px 0 0;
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
