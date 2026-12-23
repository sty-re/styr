<script lang="ts">
	/**
	 * Beginnt eine Aufnahme und führt gleich zu ihr: ohne `?rezept=` eine
	 * neue, mit ihm das Nachkochen. Läuft schon eine, fragt die Seite erst.
	 */
	import { afterNavigate, goto } from '$app/navigation';
	import { pfad } from '#lib/pfad';
	import '#lib/components/aufnahme/aufnahme.css';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	let fehler = $state<string | null>(null);
	/** Bleibt beim zweiten Versuch dieselbe: Kam nur die Antwort nicht an, entsteht nichts doppelt. */
	const id = crypto.randomUUID();
	const oeffnen = (rezept: string) => goto(pfad(`/rezepte/${rezept}/aufnehmen`), { replace: true });

	async function beginnen() {
		fehler = null;
		try {
			const a = await fetch(pfad('/rezepte/aufnehmen'), {
				method: 'POST',
				headers: { 'content-type': 'application/json', accept: 'application/json' },
				body: JSON.stringify({ id, ...(data.rezept ? { rezept: data.rezept } : {}) })
			});
			const k = (await a.json()) as { rezept?: string; fehler?: string };
			if (a.ok && k.rezept) return void oeffnen(k.rezept);
			fehler = k.fehler ?? 'Das hat nicht geklappt.';
		} catch {
			fehler = 'Keine Verbindung.';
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
		{#if fehler}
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
