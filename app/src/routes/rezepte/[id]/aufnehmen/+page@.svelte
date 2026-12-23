<script lang="ts">
	/**
	 * Beim Kochen aufnehmen (2026-12-23, docs/aufnehmen.md). Eine Seite,
	 * die den ganzen Bildschirm füllt: oben wächst der Text, darunter steht
	 * eine große Zahl, die Uhr oder das Gewicht, unten die Kamera. Nach
	 * „Beenden“ zeigt dieselbe Seite, was gemessen wurde (Durchsehen.svelte).
	 *
	 * `@` im Dateinamen: ohne die Rezeptspalte aus rezepte/+layout.svelte.
	 */
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { Aufnahmeleitung } from '#lib/aufnahme.svelte';
	import { alle_zutaten } from '#lib/rezept_dokument';
	import { schritt_von } from '#lib/aufnahme';
	import { pfad } from '#lib/pfad';
	import { wach_halten } from '#lib/wach';
	import { Waagenblick } from '#lib/waage.svelte';
	import Aktionsblatt from '#lib/components/Aktionsblatt.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import Kueche from '#lib/components/aufnahme/Kueche.svelte';
	import Durchsehen from '#lib/components/aufnahme/Durchsehen.svelte';
	import SchrittBlatt from '#lib/components/aufnahme/SchrittBlatt.svelte';
	import ZutatBlatt from '#lib/components/aufnahme/ZutatBlatt.svelte';
	import '#lib/components/aufnahme/aufnahme.css';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	// Ab hier führt die Leitung, nicht mehr die Seitendaten.
	// svelte-ignore state_referenced_locally
	const leitung = new Aufnahmeleitung(data.sicht);
	const blick = new Waagenblick();
	onMount(() => {
		if (data.waage) void blick.holen();
		const ende = leitung.oeffnen(data.waage ? () => void blick.holen() : undefined);
		const schlafen = wach_halten();
		return () => {
			ende();
			schlafen();
		};
	});

	const d = $derived(leitung.dokument);
	const durchsehen = $derived(leitung.lage.phase === 'durchsehen');
	const titel = $derived(d.titel || 'Neues Rezept');
	const leer = $derived(d.schritte.length === 0);

	let zutat_id = $state<string | null>(null);
	let schritt_id = $state<string | null>(null);
	const zutat = $derived(alle_zutaten(d).find((z) => z.id === zutat_id) ?? null);
	const schritt = $derived(schritt_von(d, schritt_id ?? undefined) ?? null);

	let frage = $state(false);
	let benennen = $state(false);
	let beendet = $state(false);
	async function verwerfen() {
		frage = false;
		beendet = true;
		beendet = await leitung.abschliessen({ art: 'verwerfen' });
	}
	const spaeter = () => goto(pfad('/rezepte'));
	/** Wo noch nichts steht, gibt es nichts zu fragen. */
	const abbrechen = () => (leer && leitung.verbunden && !leitung.lage.herkunft[d.schritte[0]?.id] ? void verwerfen() : (frage = true));
</script>

<svelte:head><title>{titel} aufnehmen – Styr</title></svelte:head>

<div class="aufnehmen" class:durchsehen>
	<header>
		<button type="button" class="kopf" onclick={() => (durchsehen && benennen ? (benennen = false) : abbrechen())} disabled={beendet}>
			<Symbol name="winkel-links" groesse="1.4em" /><span>{durchsehen && benennen ? 'Zurück' : 'Abbrechen'}</span>
		</button>
		<span class="rechts">
			{#if !leitung.verbunden}<span class="ohne" role="status" aria-label="Ohne Verbindung"><Symbol name="ohne-netz" groesse="1.35em" /></span>{/if}
			{#if !(durchsehen && benennen)}
				<button type="button" class="kopf" aria-label="Rückgängig" title="Rückgängig" disabled={!leitung.zurueck} onclick={() => leitung.nimm_zurueck()}>
					<Symbol name="zurueck" groesse="1.5em" />
				</button>
			{/if}
			{#if !durchsehen}
				<button type="button" class="kopf fett" disabled={leer} onclick={() => leitung.tun({ art: 'beenden' })}>Beenden</button>
			{/if}
		</span>
	</header>
	{#if durchsehen}
		<Durchsehen {leitung} {titel} bind:benennen onzutat={(id) => (zutat_id = id)} onschritt={(id) => (schritt_id = id)} />
	{:else}
		<Kueche {leitung} {titel} {blick} waage={data.waage} bekannte={data.bekannte} onzutat={(id) => (zutat_id = id)} onschritt={(id) => (schritt_id = id)} />
	{/if}
</div>

<ZutatBlatt {zutat} rezeptId={leitung.rezeptId} vorschlaege={leitung.sicht.vorschlaege.slice(0, 6)} bekannte={data.bekannte} ontun={(h) => leitung.tun(h)} onschliessen={() => (zutat_id = null)} />
<SchrittBlatt
	{schritt}
	laeuft={!!schritt && (leitung.lage.jetzt?.schritt === schritt.id || leitung.lage.nebenbei.some((x) => x.schritt === schritt.id))}
	zeit_s={schritt?.dauer_s ?? null}
	verben={leitung.sicht.verben}
	ontun={(h) => leitung.tun(h)}
	onschliessen={() => (schritt_id = null)}
/>
<Aktionsblatt
	offen={frage}
	aktionen={[
		{ text: 'Aufnahme löschen', zerstoerend: true, tun: verwerfen },
		{ text: 'Später weiter', tun: spaeter }
	]}
	abbrechen_text="Hier bleiben"
	onabbrechen={() => (frage = false)}
/>

<style>
	/* Der ganze Bildschirm, ohne Tab-Leiste: Hier wird gekocht. */
	.aufnehmen {
		position: fixed;
		inset: 0;
		z-index: 5;
		display: flex;
		flex-direction: column;
		background: var(--flaeche);
		padding: var(--rand-oben) max(var(--raum-5), env(safe-area-inset-right)) 0 max(var(--raum-5), env(safe-area-inset-left));
	}

	header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		min-height: 52px;
	}

	.rechts {
		display: flex;
		align-items: center;
		gap: var(--raum-4);
	}

	.kopf {
		display: inline-flex;
		align-items: center;
		gap: 2px;
		min-width: var(--treffflaeche);
		min-height: var(--treffflaeche);
		justify-content: center;
		padding: 0;
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-size: 1.1rem;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	header > .kopf {
		margin-left: -8px;
	}

	.fett {
		font-weight: 650;
	}

	.kopf:active {
		opacity: 0.6;
	}

	.kopf:disabled {
		color: var(--text-dritt);
		cursor: default;
	}

	.ohne {
		display: inline-flex;
		color: var(--text-zweit);
	}

	@media (min-width: 768px) {
		.aufnehmen {
			padding-inline: var(--raum-7);
		}
	}
</style>
