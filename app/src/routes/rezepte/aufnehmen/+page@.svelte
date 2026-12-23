<script lang="ts">
	/**
	 * Beginnt eine Aufnahme und führt gleich zu ihr: ohne `?rezept=` eine
	 * neue, mit ihm das Nachkochen. Läuft schon eine, fragt die Seite erst.
	 */
	import { afterNavigate, goto } from '$app/navigation';
	import { page } from '$app/state';
	import { anfragen_fuer } from '#lib/geraet';
	import { ohne_basis, pfad } from '#lib/pfad';
	import '#lib/components/aufnahme/aufnahme.css';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let fehler = $state<string | null>(null);
	let abgemeldet = $state(false);
	/** Bleibt beim zweiten Versuch dieselbe: Kam nur die Antwort nicht an, entsteht nichts doppelt. */
	const id = crypto.randomUUID();
	const oeffnen = (rezept: string) => goto(pfad(`/rezepte/${rezept}/aufnehmen`), { replace: true });

	async function beginnen() {
		fehler = null;
		const a = await anfragen_fuer(page.data.benutzer?.id ?? '', '/rezepte/aufnehmen')('', {
			method: 'POST',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ id, ...(data.rezept ? { rezept: data.rezept } : {}) })
		});
		abgemeldet = 'art' in a && a.art === 'abgemeldet';
		if ('art' in a) fehler = { netz: 'Keine Verbindung.', abgemeldet: 'Du bist nicht mehr angemeldet.', fehlt: 'Dieses Rezept gibt es nicht mehr.', abgelehnt: '' }[a.art] || (a as { fehler: string }).fehler;
		else {
			const k = a.inhalt as { rezept?: string; fehler?: string };
			if (k.rezept) return void oeffnen(k.rezept);
			fehler = k.fehler ?? 'Das hat nicht geklappt.';
		}
	}
	// Erst, wenn diese Seite steht: Ein Seitenwechsel mitten im Seitenwechsel verträgt nicht jeder Browser.
	afterNavigate(() => {
		if (!data.laeuft) void beginnen();
	});
</script>

<svelte:head><title>Beim Kochen aufnehmen – Styr</title></svelte:head>

{#if fehler || data.laeuft}
	<div class="beginn">
		<h1>{fehler ?? 'Es wird gerade aufgenommen.'}</h1>
		{#if abgemeldet}
			<a class="auf-text" href={pfad(`/anmelden?weiter=${encodeURIComponent(ohne_basis(page.url.pathname) + page.url.search)}`)} data-sveltekit-reload>Anmelden</a>
		{:else if fehler}
			<button type="button" class="auf-voll" onclick={beginnen}>Noch einmal</button>
			<a class="auf-text" href={pfad('/rezepte')}>Zurück</a>
		{:else if data.laeuft}
			<button type="button" class="auf-voll" onclick={() => oeffnen(data.laeuft!)}>Mitmachen</button>
			<button type="button" class="auf-text" onclick={beginnen}>Etwas anderes aufnehmen</button>
		{/if}
	</div>
{/if}

<style>
	.beginn {
		position: fixed;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--raum-4);
		padding: var(--raum-5);
		background: var(--flaeche);
		text-align: center;
	}

	h1 {
		max-width: 20ch;
		margin-bottom: var(--raum-4);
		font-size: 1.8rem;
		font-weight: 700;
		line-height: 1.2;
	}

	a {
		display: grid;
		place-items: center;
		text-decoration: none;
	}
</style>
