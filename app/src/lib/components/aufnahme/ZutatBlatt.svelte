<script lang="ts">
	/** Eine Zutat der Aufnahme benennen, ihre Menge berichtigen oder sie löschen. */
	import { hineingekommen, menge_im_satz, ohne_namen, type Handlung } from '#lib/aufnahme';
	import { menge_zerlegen, treffer_finden, type Bekanntes } from '#lib/eingabe';
	import { pfad } from '#lib/pfad';
	import type { Zutatzeile } from '#lib/rezept_dokument';
	import Blatt from '../Blatt.svelte';

	let {
		zutat,
		rezeptId,
		vorschlaege,
		bekannte,
		ontun,
		onschliessen
	}: {
		zutat: Zutatzeile | null;
		rezeptId: string;
		/** Ohne Netz, solange nichts nach dem Gewicht geraten ist. */
		vorschlaege: string[];
		bekannte: readonly Bekanntes[];
		ontun: (h: Handlung) => void;
		onschliessen: () => void;
	} = $props();

	let name = $state('');
	let menge = $state('');
	let menge_vorher = '';
	let z = $state.raw<Zutatzeile | null>(null);
	$effect(() => {
		if (!zutat || zutat.id === z?.id) {
			if (!zutat) z = null;
			return;
		}
		z = zutat;
		name = ohne_namen(zutat.name) ? '' : zutat.name;
		menge = menge_vorher = menge_im_satz(hineingekommen(zutat));
	});

	/* Gewogen und noch ohne Namen: Styr rät nach dem Gewicht. */
	let geraten = $state<string[]>([]);
	const g = $derived(zutat && ohne_namen(zutat.name) && zutat.einheit === 'g' ? zutat.menge : null);
	$effect(() => {
		geraten = [];
		if (g === null) return;
		const ab = new AbortController();
		fetch(pfad(`/rezepte/${rezeptId}/aufnehmen/namen?g=${g}`), { signal: ab.signal })
			.then(async (a) => {
				if (a.ok) geraten = ((await a.json()) as { namen: string[] }).namen.slice(0, 6);
			})
			.catch(() => {});
		return () => ab.abort();
	});

	const namen = $derived(name.trim() ? treffer_finden(name, bekannte, 6).map((t) => t.name) : geraten.length > 0 ? geraten : vorschlaege);

	function fertig(neu = name) {
		if (!z) return;
		const id = z.id;
		if (neu.trim() && neu.trim() !== z.name) ontun({ art: ohne_namen(z.name) ? 'benennen' : 'umbenennen', zutat: id, name: neu });
		if (menge.trim() !== menge_vorher) {
			const m = menge_zerlegen(menge);
			// „520“ in einem Feld, in dem „503 g“ stand, sind Gramm.
			const einheit = m.menge !== null && m.einheit === null ? hineingekommen(z).einheit : m.einheit;
			if (m.menge === null || m.menge > 0) ontun({ art: 'menge_aendern', zutat: id, menge: m.menge, einheit });
		}
		onschliessen();
	}
</script>

<Blatt offen={zutat !== null} titel={zutat?.name || 'Zutat'} klein {onschliessen}>
	{#snippet links()}<button type="button" class="auf-kopfknopf" onclick={onschliessen}>Abbrechen</button>{/snippet}
	{#snippet rechts()}<button type="button" class="auf-kopfknopf" onclick={() => fertig()}>Fertig</button>{/snippet}
	<form
		onsubmit={(e) => {
			e.preventDefault();
			fertig();
		}}
	>
		<input class="auf-gross" bind:value={name} placeholder="Was ist das?" aria-label="Name" autocomplete="off" enterkeyhint="done" />
		{#if namen.length > 0}
			<div class="auf-worte namen">
				{#each namen as n (n)}<button type="button" class="auf-text" onclick={() => fertig(n)}>{n}</button>{/each}
			</div>
		{/if}
		<label class="auf-zeile"><span>Menge</span><input bind:value={menge} placeholder="500 g" autocomplete="off" enterkeyhint="done" /></label>
		<button
			type="button"
			class="auf-text rot"
			onclick={() => {
				if (z) ontun({ art: 'zutat_weg', zutat: z.id });
				onschliessen();
			}}>Löschen</button
		>
		<button type="submit" hidden aria-label="Fertig"></button>
	</form>
</Blatt>

<style>
	form {
		padding: var(--raum-2) 0 var(--raum-3);
	}

	.namen {
		margin: var(--raum-2) 0;
	}

	label {
		margin-top: var(--raum-3);
	}
</style>
