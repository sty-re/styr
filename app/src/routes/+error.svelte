<script lang="ts">
	/**
	 * Eigene Fehlerseite (2026-12-05, aus der Torterei). Vorher zeigte
	 * SvelteKit seine nackte Standardseite: weiß, ohne Tab-Leiste, ohne
	 * Weg zurück – in der App vom Home-Bildschirm eine Sackgasse.
	 * feedback.md / writing.md: sagen, was los ist, und einen Weg
	 * anbieten, ohne Fachbegriffe und ohne Entschuldigung.
	 */
	import { page } from '$app/state';
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import AdressHinweis from '#lib/components/AdressHinweis.svelte';
	import { pfad } from '#lib/pfad';
	import { neu_oeffnen } from '#lib/neu_oeffnen';
	import { antwortet } from '#lib/wecken';

	/* Fehlte nur die Verbindung, etwa als das Skript der Seite kommen sollte, lädt Styr von selbst neu, sobald der Server antwortet (2026-12-27). Der Browser merkt sich ein gescheitertes Skript, ein zweiter Tipp hülfe nicht. */
	const NOCHMAL_MS = 3000;
	$effect(() => {
		if (!(page.error as App.Error | null)?.netz) return;
		let weg = false;
		let uhr = setTimeout(nachsehen, 500);
		async function nachsehen() {
			const da = await antwortet();
			// Inzwischen ist jemand weitergegangen.
			if (weg) return;
			// Eben erst neu geladen, und es half nicht: später noch einmal.
			if (!da || !neu_oeffnen()) uhr = setTimeout(nachsehen, NOCHMAL_MS);
		}
		return () => {
			weg = true;
			clearTimeout(uhr);
		};
	});

	const nicht_da = $derived(page.status === 404);
	// 403 kommt vor allem von einem abgelehnten Formular, etwa wenn ORIGIN
	// nicht zur Adresse im Browser passt (AdressHinweis sagt dann, was fehlt).
	const abgelehnt = $derived(page.status === 403);
	const titel = $derived(nicht_da ? 'Das gibt es nicht mehr' : 'Das hat nicht geklappt');
	const text = $derived(
		nicht_da
			? 'Vielleicht wurde es gerade gelöscht – oder der Link ist alt.'
			: abgelehnt
				? 'Styr hat das abgelehnt.'
				: 'Styr kommt gerade nicht an seine Daten. Gleich noch einmal versuchen.'
	);
</script>

<svelte:head><title>{titel} – Styr</title></svelte:head>

<Seite>
	<div class="fehler">
		<Symbol name="liste" groesse="2.4em" />
		<h1>{titel}</h1>
		<p>{text}</p>
		{#if abgelehnt}<AdressHinweis />{/if}
		<div class="wege">
			{#if !nicht_da}
				<button type="button" class="haupt" onclick={() => location.reload()}>Neu laden</button>
			{/if}
			<a class:haupt={nicht_da} href={pfad('/liste')}>Zur Einkaufsliste</a>
		</div>
		<p class="code">Fehler {page.status}</p>
	</div>
</Seite>

<style>
	.fehler {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: var(--raum-2);
		padding: var(--raum-6) 0 var(--raum-7);
		color: var(--text-dritt);
	}

	h1 {
		font-size: var(--titel-3);
		font-weight: 600;
		color: var(--text);
		margin-top: var(--raum-2);
	}

	p {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		max-width: 26rem;
	}

	.wege {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--raum-1);
		margin-top: var(--raum-3);
	}

	.wege a,
	.wege button {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-5);
		border: none;
		border-radius: var(--radius-rund);
		background: none;
		color: var(--akzent);
		font-size: var(--koerper);
		text-decoration: none;
		cursor: pointer;
	}

	.wege .haupt {
		background: var(--akzent);
		color: var(--text-auf-akzent);
		font-weight: 500;
	}

	.code {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		margin-top: var(--raum-4);
	}
</style>
