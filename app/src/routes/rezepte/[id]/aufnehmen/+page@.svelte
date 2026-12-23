<script lang="ts">
	/**
	 * Beim Kochen aufnehmen (2026-12-23, docs/aufnehmen.md). Eine Seite,
	 * die den ganzen Bildschirm füllt: oben wächst der Text, darunter steht
	 * eine große Zahl, die Uhr oder das Gewicht, unten die Kamera. Nach
	 * „Beenden“ zeigt dieselbe Seite, was gemessen wurde (Durchsehen.svelte).
	 *
	 * `@` im Dateinamen: ohne die Rezeptspalte aus rezepte/+layout.svelte.
	 */
	import { onMount, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { Aufnahmeleitung } from '#lib/aufnahme.svelte';
	import { leitung_fuer, schlange_fuer } from '#lib/aufnahme_schlange';
	import { festhalten } from '#lib/geraet';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { keine_verbindung } from '#lib/netz';
	import { nachholen } from '#lib/rezept_leitung';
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
	const wer = untrack(() => page.data.benutzer?.id ?? '');
	const sagen = (text: string) => hinweis_zeigen({ text }, 6000);
	const bearbeitung = untrack(() => ({ wer, rezept: data.sicht.rezeptId, id: crypto.randomUUID() }));
	const weiter = (rezept: string | null) => void goto(pfad(rezept ? `/rezepte/${rezept}` : '/rezepte'), { replace: true, refreshAll: true });
	const leitung = untrack(() => new Aufnahmeleitung(data.sicht, { leitung: leitung_fuer(bearbeitung), schlange: schlange_fuer(bearbeitung), sagen, weiter }));
	const blick = new Waagenblick();

	onMount(() => {
		const los = festhalten(bearbeitung);
		const schlafen = wach_halten();
		const wiegt = () => data.waage && void blick.holen();
		let quelle: EventSource | null = null;
		const kanal = () => {
			if (quelle || typeof EventSource === 'undefined') return;
			quelle = new EventSource(pfad('/live'));
			quelle.addEventListener('open', () => {
				leitung.holen();
				wiegt();
			});
			quelle.addEventListener('aufnahme', () => leitung.holen());
			// Am selben Entwurf schreibt vielleicht jemand im Editor.
			quelle.addEventListener('rezepte', () => leitung.holen());
			quelle.addEventListener('waage', wiegt);
		};
		// iOS kappt den Kanal im Hintergrund ohnehin, wie in lib/live.ts.
		const sichtbar = () => {
			if (document.visibilityState === 'hidden') {
				quelle?.close();
				quelle = null;
				return;
			}
			kanal();
			leitung.wieder_da();
		};
		const online = () => leitung.wieder_da();
		kanal();
		wiegt();
		// Vom letzten Mal lag vielleicht noch etwas im Gerät. Es kommt wie von einem anderen Gerät hier an.
		void nachholen(wer, sagen);
		document.addEventListener('visibilitychange', sichtbar);
		window.addEventListener('online', online);
		return () => {
			quelle?.close();
			schlafen();
			document.removeEventListener('visibilitychange', sichtbar);
			window.removeEventListener('online', online);
			void leitung.schliessen().then((offen) => {
				los();
				if (offen) void nachholen(wer, sagen);
			});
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
		beendet = await leitung.abschliessen({ art: 'verwerfen', ...(leer ? { nur_leer: true } : {}) });
	}
	/** Im Editor geht es mit demselben Entwurf weiter, und von dort zurück hierher. */
	async function bearbeiten() {
		frage = false;
		if (await leitung.alles_oben()) await goto(pfad(`/rezepte/${leitung.rezeptId}/bearbeiten`));
		else if (leitung.verbindung !== 'abgemeldet') keine_verbindung();
	}
	const spaeter = () => goto(pfad('/rezepte'));
	/** Wo noch nichts steht, gibt es nichts zu fragen. */
	const abbrechen = () => (leer && leitung.lage.art === 'neu' && leitung.verbindung === 'da' ? void verwerfen() : (frage = true));
</script>

<svelte:head><title>{titel} aufnehmen – Styr</title></svelte:head>

<div class="aufnehmen" class:durchsehen>
	<header>
		<button type="button" class="kopf" onclick={() => (durchsehen && benennen ? (benennen = false) : abbrechen())} disabled={beendet}>
			<Symbol name="winkel-links" groesse="1.4em" /><span>{durchsehen && benennen ? 'Zurück' : 'Abbrechen'}</span>
		</button>
		<span class="rechts">
			{#if leitung.verbindung === 'ohne_netz' && leitung.gemerkt}<span class="ohne" role="status" aria-label="Ohne Verbindung"><Symbol name="ohne-netz" groesse="1.35em" /></span>{/if}
			{#if !(durchsehen && benennen)}
				<button type="button" class="kopf" aria-label="Rückgängig" title="Rückgängig" disabled={!leitung.zurueck} onclick={() => leitung.nimm_zurueck()}>
					<Symbol name="zurueck" groesse="1.5em" />
				</button>
			{/if}
			{#if durchsehen && !benennen}
				<button type="button" class="kopf" onclick={bearbeiten}>Bearbeiten</button>
			{:else if !durchsehen}
				<button type="button" class="kopf fett" disabled={leer} onclick={() => leitung.tun({ art: 'beenden' })}>Beenden</button>
			{/if}
		</span>
	</header>
	{#if leitung.verbindung === 'abgemeldet' || !leitung.gemerkt}
		<p class="meldung" role="status">
			{leitung.verbindung === 'abgemeldet' ? 'Du bist nicht mehr angemeldet.' : ''}
			{leitung.gemerkt ? 'Alles bleibt auf diesem Gerät.' : 'Was noch nicht gesichert ist, steht nur auf dieser Seite. Lass sie offen.'}
			{#if leitung.verbindung === 'abgemeldet'}
				<a href={pfad(`/anmelden?weiter=${encodeURIComponent(`/rezepte/${leitung.rezeptId}/aufnehmen`)}`)} data-sveltekit-reload target={leitung.gemerkt ? undefined : '_blank'}>Anmelden</a>
			{/if}
		</p>
	{/if}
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
		...(durchsehen ? [] : [{ text: 'Im Editor öffnen', tun: () => void bearbeiten() }]),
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

	.meldung {
		padding: var(--raum-2) 0;
		font-size: 1.1rem;
	}

	.meldung a {
		color: var(--akzent);
		font-weight: 600;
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
