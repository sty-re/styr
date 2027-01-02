<script lang="ts">
	import { ansagen } from '#lib/ansage';
	import { enhance } from '$app/forms';
	import Aktionsblatt from '#lib/components/Aktionsblatt.svelte';
	import { einstellungs_aktion } from '#lib/einstellungen';
	import { braucht_adresse } from '#lib/ha_app';
	import { pfad } from '#lib/pfad';
	import type { PageData } from './$types';

	/**
	 * Kalender-Abo (2026-12-04, Paket C, Muster aus der Torterei).
	 * Abonniert wird über `webcal://` – Safari reicht das an die
	 * Kalender-App weiter. Neue Adresse und Beenden fragen nach
	 * (action-sheets.md), weil danach jedes eingerichtete Abo auf allen
	 * Geräten des Haushalts ins Leere läuft. In der Seitenleiste von Home
	 * Assistant fehlt ohne ORIGIN die Adresse, auch wenn das Abo läuft:
	 * Dann steht da, was zu tun ist, und beenden lässt es sich trotzdem.
	 */
	let { data }: { data: PageData } = $props();

	/* Als Seite (+page.svelte) und im Einstellungsblatt (2026-12-04). */
	const aktion = einstellungs_aktion();

	let frage = $state<'erneuern' | 'beenden' | null>(null);
	let kopiert = $state(false);
	let form_erneuern: HTMLFormElement | undefined = $state();
	let form_beenden: HTMLFormElement | undefined = $state();

	async function kopieren() {
		if (!data.abo) return;
		try {
			await navigator.clipboard.writeText(data.abo.https);
			kopiert = true;
			ansagen('Kopiert');
			setTimeout(() => (kopiert = false), 2000);
		} catch {
			// Ohne Zugriff auf die Zwischenablage bleibt die Adresse unten zum Markieren.
		}
	}

	function bestaetigt() {
		const f = frage === 'erneuern' ? form_erneuern : form_beenden;
		frage = null;
		f?.requestSubmit();
	}
</script>

	{#if !data.abo}
		<section class="leer">
			<p>Der Essensplan erscheint im Kalender von iPhone und iPad und aktualisiert sich etwa stündlich.</p>
			<p class="fussnote">Eine Adresse für den ganzen Haushalt, für alle dieselbe.</p>
			<p class="fussnote">Ganztägig, mit dem Rezept. Nie Einkaufsliste oder Vorrat.</p>
			{#if data.ohne_adresse}
				<p class="fehlt">{braucht_adresse('Das Abo braucht')}</p>
			{:else}
				<form method="POST" action={pfad('/einstellungen/kalender?/einrichten')} use:enhance={aktion}>
					<button class="hauptknopf">Abo einrichten</button>
				</form>
			{/if}
		</section>
	{:else}
		<section>
			<div class="karte">
				<a class="zeile akzent" href={data.abo.webcal}>Im Kalender abonnieren</a>
				<button type="button" class="zeile akzent knopfzeile" onclick={kopieren}>
					<span>Adresse kopieren</span>
					<span class="wert">{kopiert ? 'Kopiert' : ''}</span>
				</button>
			</div>
			<p class="fussnote">
				Beim Abonnieren als Account <strong>„Auf meinem iPhone“</strong> wählen (am iPad „Auf meinem iPad“).
				Dann holt das iPhone den Kalender selbst. iCloud kommt an eine Adresse im eigenen Netz nicht heran, das Abo
				bliebe leer. Aktualisiert wird, solange das iPhone Styr erreicht.
			</p>
			<p class="fussnote">
				Drin ist alles ab {data.tage_zurueck} Tagen zurück. Geänderte Essen stimmen beim nächsten Abruf;
				sofort geht es in der Kalender-App unter „Kalender“: die Liste nach unten ziehen.
			</p>
			<p class="fussnote adresse">{data.abo.https}</p>
		</section>
	{/if}

	{#if data.an}
		<section>
			<div class="karte">
				{#if data.abo}
					<button type="button" class="zeile akzent knopfzeile" onclick={() => (frage = 'erneuern')}>
						Neue Adresse erstellen
					</button>
				{/if}
				<button type="button" class="zeile rot knopfzeile" onclick={() => (frage = 'beenden')}>Abo beenden</button>
			</div>
			<p class="fussnote">
				{#if data.abo}
					Die Adresse gilt für den ganzen Haushalt. Eine neue macht die alte sofort ungültig, auf allen Geräten, auch
					bei den anderen.
				{:else}
					Eingerichtet ist das Abo schon, für den ganzen Haushalt. Es fehlt nur die Adresse.
				{/if}
			</p>
		</section>

		<form method="POST" action={pfad('/einstellungen/kalender?/erneuern')} use:enhance={aktion} bind:this={form_erneuern} hidden></form>
		<form method="POST" action={pfad('/einstellungen/kalender?/beenden')} use:enhance={aktion} bind:this={form_beenden} hidden></form>
	{/if}

<Aktionsblatt
	offen={frage !== null}
	nachricht={frage === 'erneuern'
		? 'Die bisherige Adresse hört sofort auf zu funktionieren, auf allen Geräten. Eingerichtete Abos müssen neu abonniert werden.'
		: 'Die Adresse hört sofort auf zu funktionieren, auf allen Geräten. Das Abo im Kalender bitte zusätzlich dort löschen.'}
	aktionen={[
		frage === 'erneuern'
			? { text: 'Neue Adresse erstellen', tun: bestaetigt }
			: { text: 'Abo beenden', zerstoerend: true, tun: bestaetigt }
	]}
	onabbrechen={() => (frage = null)}
/>

<style>
	section {
		margin-bottom: var(--raum-5);
	}

	.leer {
		display: flex;
		flex-direction: column;
		gap: var(--raum-2);
		padding: 0 var(--raum-4);
	}

	.leer .fussnote {
		padding: 0;
	}

	.leer form,
	.leer .fehlt {
		margin-top: var(--raum-4);
	}

	.hauptknopf {
		width: 100%;
		min-height: var(--zeile);
		border: none;
		border-radius: var(--radius-rund);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}

	.karte {
		background: var(--flaeche);
		border-radius: var(--radius);
		overflow: hidden;
	}

	.zeile {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-4);
		min-height: var(--zeile);
		/* Zwei Zeilen Text werden damit 60 px hoch. */
		padding: 9px var(--raum-4);
		font-size: var(--koerper);
		text-decoration: none;
	}

	.knopfzeile {
		width: 100%;
		background: none;
		border: none;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.zeile:active {
		background: var(--flaeche-gedrueckt);
	}

	.akzent {
		color: var(--akzent);
	}

	.rot {
		color: var(--schwere-kritisch);
	}

	.wert {
		color: var(--text-zweit);
	}

	.fussnote {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: var(--raum-2) var(--raum-4) 0;
	}

	.adresse {
		font-family: ui-monospace, monospace;
		word-break: break-all;
		user-select: all;
		-webkit-user-select: all;
	}
</style>
