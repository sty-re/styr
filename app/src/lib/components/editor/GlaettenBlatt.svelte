<script lang="ts">
	import { statusmeldung } from '#lib/statusmeldung';
	/**
	 * „Sätze glätten“: Vorher und Nachher je Schritt, wie im Vergleich der
	 * Fassungen. Angenommen wird einzeln oder alles auf einmal. Dass sich
	 * nur der Klang ändert, hat der Server geprüft (lib/saetze_glaetten.ts).
	 */
	import './editor.css';
	import { untrack } from 'svelte';
	import type { Vorschlag } from '#lib/saetze_glaetten';
	import { stelle_von } from '#lib/rezept_bearbeiten';
	import type { Rezeptdokument } from '#lib/rezept_dokument';
	import type { Scheitern } from '#lib/rezept_editor.svelte';
	import type { Lesewege } from '#lib/rezept_leitung';
	import { worte_vergleichen } from '#lib/rezept_unterschied';
	import Formblatt from '../Formblatt.svelte';

	let {
		dokument,
		wege,
		festhalten,
		offen,
		hinweis,
		warum,
		ongesehen,
		onnehmen,
		onschliessen
	}: {
		dokument: Rezeptdokument;
		wege: Pick<Lesewege, 'glaetten'>;
		/** Hält den Stand auf dem Schirm fest, bevor sich etwas ändert. Fehlt, wo der Server das beim Übernehmen tut. */
		festhalten?: Lesewege['festhalten'];
		offen: boolean;
		/** Wohin die Sätze gehen, nur beim ersten Mal. Dann fragt das Blatt erst. */
		hinweis: string | null;
		warum: (a: Scheitern) => string;
		/** Der Hinweis ist gelesen, es ging los. */
		ongesehen: () => void;
		/** Diese Sätze gelten, in einem Zug. */
		onnehmen: (vorschlaege: Vorschlag[]) => void;
		onschliessen: () => void;
	} = $props();

	let vorschlaege = $state.raw<Vorschlag[] | null>(null);
	let fehler = $state<string | null>(null);
	let laeuft = $state.raw<AbortController | null>(null);

	/** Hält die erste Übernahme in diesem Blatt den Stand davor fest? */
	let festgehalten = false;
	let nimmt = $state(false);

	// Gefragt wird beim Öffnen, einmal. Danach ändern sich Hinweis und Rezept, und das fragt nichts noch einmal.
	$effect(() => {
		if (!offen) return;
		untrack(() => {
			vorschlaege = null;
			fehler = null;
			festgehalten = false;
			if (hinweis === null) void fragen();
		});
		return () => {
			untrack(() => laeuft)?.abort();
			laeuft = null;
		};
	});

	async function fragen() {
		if (laeuft) return;
		const weg = (laeuft = new AbortController());
		fehler = null;
		const a = await wege.glaetten(dokument, weg.signal);
		if (weg.signal.aborted) return;
		laeuft = null;
		if (a.art === 'da') vorschlaege = a.vorschlaege;
		// Bei einem neuen Empfänger steht der Hinweis wieder da.
		else if (a.art !== 'hinweis') fehler = warum(a);
	}
	/** Nur, was zum Satz passt, wie er jetzt dasteht: Vielleicht hat ihn inzwischen jemand geändert. */
	const gezeigt = $derived((vorschlaege ?? []).filter((v) => dokument.schritte.some((s) => s.id === v.id && s.text === v.alt)));

	/** Der Punkt am Ende zählt nicht als Unterschied, sonst stünde das letzte Wort zweimal da. */
	const mit_ende = (v: Vorschlag) => (/[.!?]$/.test(v.alt) ? v.alt : v.alt + (v.neu.match(/[.!?]$/)?.[0] ?? ''));

	async function nehmen(welche: Vorschlag[]) {
		if (nimmt) return;
		if (festhalten && !festgehalten) {
			nimmt = true;
			const a = await festhalten(dokument);
			nimmt = false;
			if (!offen) return;
			if (a.art !== 'da') return void (fehler = warum(a));
			festgehalten = true;
		}
		onnehmen(welche);
		const ids = new Set(welche.map((v) => v.id));
		vorschlaege = (vorschlaege ?? []).filter((v) => !ids.has(v.id));
		if (gezeigt.length === 0) onschliessen();
	}
</script>

<Formblatt {offen} titel="Sätze glätten" {onschliessen}>
	{#snippet links()}<button type="button" class="kopfknopf" onclick={onschliessen}>Schließen</button>{/snippet}
	{#snippet rechts()}
		{#if gezeigt.length > 1}<button type="button" class="kopfknopf fett" aria-label="Alle übernehmen" onclick={() => nehmen(gezeigt)}>Alle</button>{/if}
	{/snippet}
	{#if laeuft}
		<p class="lage" use:statusmeldung>Sätze werden gelesen …</p>
	{:else if fehler}
		<p class="lage" use:statusmeldung>{fehler}</p>
		<button type="button" class="ed-aktion" onclick={() => (vorschlaege ? (fehler = null) : fragen())}>Noch einmal</button>
	{:else if vorschlaege === null && hinweis}
		<p class="lage">{hinweis}</p>
		<button
			type="button"
			class="ed-voll"
			onclick={() => {
				ongesehen();
				void fragen();
			}}>Vorschläge holen</button
		>
	{:else if vorschlaege && gezeigt.length === 0}
		<p class="lage" use:statusmeldung>Die Sätze sind schon gut so.</p>
	{:else}
		<ol>
			{#each gezeigt as v (v.id)}
				<li>
					<p class="satz">
						{#each worte_vergleichen(mit_ende(v), v.neu) as t, i (i)}{#if i > 0}{' '}{/if}{#if t.art === 'weg'}<del>{t.text}</del>{:else if t.art === 'dazu'}<ins>{t.text}</ins>{:else}{t.text}{/if}{/each}
					</p>
					<button type="button" class="ed-aktion" aria-label="Schritt {stelle_von(dokument, v.id) + 1} übernehmen" onclick={() => nehmen([v])}>Übernehmen</button>
				</li>
			{/each}
		</ol>
	{/if}
</Formblatt>

<style>
	.lage {
		padding: var(--raum-5) 0;
		font-size: 1.2rem;
		line-height: 1.4;
	}

	ol {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	li {
		padding: var(--raum-4) 0 var(--raum-1);
	}

	li + li {
		border-top: 0.5px solid var(--linie-stark);
	}

	.satz {
		font-size: 1.35rem;
		line-height: 1.4;
	}

	del {
		color: var(--text-zweit);
		text-decoration-thickness: 1.5px;
	}

	ins {
		color: var(--akzent);
		font-weight: 650;
		text-decoration: none;
	}
</style>
