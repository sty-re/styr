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
	import type { Handlungen } from '#lib/aufnahme_schlange';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { Hinweise } from '#lib/ki_hinweise.svelte';
	import { keine_verbindung } from '#lib/netz';
	import { ablage_fuer, aufnahme_behalten, aufnahmewege_fuer, bei_abmeldung, festhalten, lesewege_fuer, nachholen, uebernehmen, verbindung_meldung } from '#lib/rezept_leitung';
	import { neue_id } from '#lib/uuid';
	import { rezept_leer } from '#lib/rezept_bearbeiten';
	import { alle_zutaten } from '#lib/rezept_dokument';
	import { schritt_von } from '#lib/aufnahme';
	import { pfad } from '#lib/pfad';
	import { wach_halten } from '#lib/wach';
	import { Waagenblick } from '#lib/waage.svelte';
	import Aktionsblatt from '#lib/components/Aktionsblatt.svelte';
	import Liegengeblieben from '#lib/components/Liegengeblieben.svelte';
	import NichtVerlieren from '#lib/components/NichtVerlieren.svelte';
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
	const bearbeitung = untrack(() => ({ wer, rezept: data.sicht.rezeptId, id: neue_id() }));
	const weiter = (rezept: string | null) => void goto(pfad(rezept ? `/rezepte/${rezept}` : '/rezepte'), { replace: true, refreshAll: true });
	const wege = untrack(() => aufnahmewege_fuer(bearbeitung));
	const hinweise = untrack(() => new Hinweise(data.ki));
	const lesewege = untrack(() => lesewege_fuer(bearbeitung.rezept, wer, hinweise));
	const leitung = untrack(() => new Aufnahmeleitung(data.sicht, { wege, ablage: ablage_fuer<Handlungen>(bearbeitung), sagen, weiter }));
	let liegengeblieben: Liegengeblieben | undefined = $state();
	const blick = new Waagenblick();

	onMount(() => {
		const los = festhalten(bearbeitung, () => leitung.neu_ablegen());
		const ohne_abmeldung = bei_abmeldung(wer, () => leitung.beenden());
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
				leitung.sofort_merken();
				quelle?.close();
				quelle = null;
				return;
			}
			kanal();
			leitung.wieder_da();
			void liegengeblieben?.nachsehen();
		};
		const online = () => leitung.wieder_da();
		kanal();
		wiegt();
		// Vom letzten Mal lag vielleicht noch etwas im Gerät. Es kommt wie von einem anderen Gerät hier an.
		void nachholen(wer, sagen).then(() => liegengeblieben?.nachsehen());
		const weg = () => leitung.sofort_merken();
		window.addEventListener('pagehide', weg);
		document.addEventListener('visibilitychange', sichtbar);
		window.addEventListener('online', online);
		return () => {
			quelle?.close();
			ohne_abmeldung();
			schlafen();
			document.removeEventListener('visibilitychange', sichtbar);
			window.removeEventListener('online', online);
			window.removeEventListener('pagehide', weg);
			void leitung.schliessen().then((offen) => {
				los();
				if (offen) void nachholen(wer, sagen);
			});
		};
	});

	$effect(() => {
		// In einem anderen Tab abgemeldet: Hier steht nichts mehr, das jemand anderes lesen könnte.
		if (leitung.verbindung === 'beendet') window.location.replace(pfad('/anmelden'));
	});

	const d = $derived(leitung.dokument);
	const durchsehen = $derived(leitung.lage.phase === 'durchsehen');
	const titel = $derived(d.titel || 'Neues Rezept');
	const leer = $derived(rezept_leer(d));

	let zutat_id = $state<string | null>(null);
	let schritt_id = $state<string | null>(null);
	const zutat = $derived(alle_zutaten(d).find((z) => z.id === zutat_id) ?? null);
	const schritt = $derived(schritt_von(d, schritt_id ?? undefined) ?? null);

	let frage = $state(false);
	let benennen = $state(false);
	let beendet = $state(false);
	async function verwerfen(nur_leer = false) {
		frage = false;
		beendet = true;
		if (leitung.verbindung === 'geloescht') return leitung.wegwerfen();
		beendet = await leitung.abschliessen({ art: 'verwerfen', ...(nur_leer ? { nur_leer } : {}) });
		// Der Server kennt etwas, das hier nicht zu sehen ist: Dann entscheidet jemand.
		if (nur_leer && !beendet && leitung.verbindung === 'gesichert') frage = true;
	}
	/** Im Editor geht es mit demselben Entwurf weiter, und von dort zurück hierher. */
	async function bearbeiten() {
		frage = false;
		if (await leitung.alles_oben()) await goto(pfad(`/rezepte/${leitung.rezeptId}/bearbeiten`));
		else if (leitung.verbindung !== 'abgemeldet') keine_verbindung();
	}
	/** Das Rezept ist gelöscht, aber hier steht noch etwas: Daraus wird wieder ein Entwurf, und die Aufnahme geht in ihm weiter. */
	let behaelt = $state(false);
	async function behalten() {
		behaelt = true;
		const war_fertig = durchsehen;
		const { stand, fotos } = await leitung.herausgeben();
		if (await aufnahme_behalten(bearbeitung, stand, fotos)) await goto(pfad(war_fertig ? `/rezepte/${bearbeitung.rezept}/bearbeiten` : `/rezepte/aufnehmen?rezept=${bearbeitung.rezept}`), { replace: true });
		else {
			sagen('Keine Verbindung. Deine Aufnahme liegt auf diesem Gerät und steht unter Rezepte, sobald sie wieder da ist.');
			await goto(pfad('/rezepte'), { replace: true });
		}
	}
	const spaeter = () => goto(pfad('/rezepte'));
	/** Wo noch nichts steht, gibt es nichts zu fragen. */
	const abbrechen = () => (leer && leitung.lage.art === 'neu' && leitung.verbindung === 'gesichert' ? void verwerfen(true) : (frage = true));
</script>

<svelte:head><title>{titel} aufnehmen – Styr</title></svelte:head>

{#if leitung.verbindung !== 'beendet'}
<div class="aufnehmen" class:durchsehen>
	<header>
		<button type="button" class="kopf" onclick={() => (durchsehen && benennen ? (benennen = false) : abbrechen())} disabled={beendet}>
			<Symbol name="winkel-links" groesse="1.4em" /><span>{durchsehen && benennen ? 'Zurück' : 'Abbrechen'}</span>
		</button>
		<span class="rechts">
			{#if leitung.verbindung === 'ohne_netz' && leitung.ablage_geht}<span class="ohne" role="status" aria-label="Ohne Verbindung"><Symbol name="ohne-netz" groesse="1.35em" /></span>{/if}
			{#if !(durchsehen && benennen)}
				<button type="button" class="kopf" aria-label="Rückgängig" title="Rückgängig" disabled={!leitung.zurueck} onclick={() => leitung.nimm_zurueck()}>
					<Symbol name="zurueck" groesse="1.5em" />
				</button>
			{/if}
			{#if durchsehen && !benennen}
				<button type="button" class="kopf" onclick={bearbeiten}>Bearbeiten</button>
			{:else if !durchsehen}
				<button type="button" class="kopf fett" disabled={d.schritte.length === 0} onclick={() => leitung.tun({ art: 'beenden' })}>Beenden</button>
			{/if}
		</span>
	</header>
	{#if leitung.verbindung === 'geloescht'}
		<p class="meldung" role="status">Das Rezept wurde gelöscht. Deine Aufnahme als neues Rezept behalten?</p>
		<div class="wahl">
			<button type="button" class="auf-text" disabled={behaelt} onclick={behalten}>Behalten</button>
			<button type="button" class="auf-text rot" disabled={behaelt} onclick={() => (frage = true)}>Verwerfen</button>
		</div>
	{/if}
	{#each leitung.abgelehnt as f (f.id)}
		<p class="meldung" role="status">Ein Foto ließ sich nicht hochladen. {f.grund}</p>
		<div class="wahl">
			<button type="button" class="auf-text" onclick={() => leitung.foto_nochmal(f.id)}>Noch einmal</button>
			<button type="button" class="auf-text rot" onclick={() => leitung.foto_wegnehmen(f.id)}>Foto entfernen</button>
		</div>
	{/each}
	{#if leitung.verbindung === 'abgemeldet' || (leitung.verbindung === 'ohne_netz' && !leitung.ablage_geht)}
		<p class="meldung" role="status">
			{verbindung_meldung(leitung.verbindung === 'abgemeldet' ? 'abgemeldet' : 'ohne_netz', leitung.ablage_geht)}
			{#if leitung.verbindung === 'abgemeldet'}
				<a href={pfad(`/anmelden?weiter=${encodeURIComponent(`/rezepte/${leitung.rezeptId}/aufnehmen`)}`)} data-sveltekit-reload target={leitung.ablage_geht ? undefined : '_blank'}>Anmelden</a>
			{/if}
		</p>
	{/if}
	<Liegengeblieben bind:this={liegengeblieben} {wer} rezept={leitung.rezeptId} nur_aufnahmen nehmen={async (a) => {
		const e = await uebernehmen(a, null, sagen);
		leitung.holen();
		return e;
	}} />
	{#if durchsehen}
		<Durchsehen {leitung} {titel} wege={lesewege} {hinweise} lesen={data.ki.lesen !== null} bind:benennen onzutat={(id) => (zutat_id = id)} onschritt={(id) => (schritt_id = id)} />
	{:else}
		<Kueche {leitung} suchen={wege.namen} wege={lesewege} {hinweise} sprache={data.ki.sprache !== null} lesen={data.ki.lesen !== null} {titel} {blick} waage={data.waage} bekannte={data.bekannte} onzutat={(id) => (zutat_id = id)} onschritt={(id) => (schritt_id = id)} />
	{/if}
</div>
{/if}

<NichtVerlieren ginge_verloren={() => !leitung.gemerkt} kommt_noch={() => leitung.ablage_geht} />
<ZutatBlatt {zutat} suchen={wege.namen} vorschlaege={leitung.sicht.vorschlaege.slice(0, 6)} bekannte={data.bekannte} ontun={(h) => leitung.tun(h)} onschliessen={() => (zutat_id = null)} />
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
		{ text: leitung.lage.aus_entwurf ? 'Entwurf löschen' : 'Aufnahme löschen', zerstoerend: true, tun: () => void verwerfen() },
		...(durchsehen || leitung.verbindung === 'geloescht' ? [] : [{ text: 'Im Editor öffnen', tun: () => void bearbeiten() }]),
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

	.wahl {
		display: flex;
		gap: var(--raum-5);
		border-bottom: 0.5px solid var(--linie-stark);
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
