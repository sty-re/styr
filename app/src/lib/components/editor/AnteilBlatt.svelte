<script lang="ts" module>
	import { zahl_zeigen } from '#lib/menge';
	const BRUCH: Record<string, string> = { '0.25': '¼', '0.5': '½', '0.75': '¾' };
	/** Wie viel vom anderen Rezept: „ganz“, „½“, „2 ×“. */
	export const anteil_text = (faktor: number) => (faktor === 1 ? 'ganz' : (BRUCH[String(faktor)] ?? `${zahl_zeigen(faktor)} ×`));
</script>

<script lang="ts">
	/** Wie viel von einem Rezept im Rezept gebraucht wird. */
	import { schritt_aendern, schritt_entfernen } from '#lib/rezept_bearbeiten';
	import type { RezeptEditor } from '#lib/rezept_editor.svelte';
	import { anteil_weiter } from '#lib/schrittweite';
	import { zuletzt } from '#lib/zuletzt.svelte';
	import Formblatt from '../Formblatt.svelte';
	import Zahlfeld from './Zahlfeld.svelte';

	let {
		editor,
		schritt,
		portionen,
		onschliessen
	}: { editor: RezeptEditor; schritt: string | null; /** So viele gibt das andere Rezept im Ganzen. */ portionen: number; onschliessen: () => void } = $props();

	const gezeigt = zuletzt(() => (schritt ? (editor.dok.schritte.find((s) => s.id === schritt) ?? null) : null));
	const s = $derived(gezeigt.wert);
	const faktor = $derived(s?.unterrezept?.faktor ?? 1);
	const gibt = $derived(Math.round(faktor * portionen * 10) / 10);
</script>

<Formblatt tippen offen={schritt !== null} titel="Anteil" klein {onschliessen} onweg={gezeigt.leeren}>
	{#snippet rechts()}
		<button type="button" class="kopfknopf fett" onclick={onschliessen}>Fertig</button>
	{/snippet}
	{#if s?.unterrezept}
		<Zahlfeld
			wert={faktor}
			beschriftung="Wie oft das Rezept"
			weiter={anteil_weiter}
			onwert={(w) =>
				w && editor.aendern((d) => schritt_aendern(d, s.id, { unterrezept: { id: s.unterrezept!.id, faktor: Math.min(100, Math.max(0.01, w)) } }), `anteil:${s.id}`)}
		>
			<span class="gibt">{zahl_zeigen(gibt)} {gibt === 1 ? 'Portion' : 'Portionen'}</span>
		</Zahlfeld>
		<button
			type="button"
			class="ed-zeile ed-rot"
			onclick={() => {
				onschliessen();
				editor.aendern((d) => schritt_entfernen(d, s.id));
			}}
		>
			<span>Entfernen</span>
		</button>
	{/if}
</Formblatt>

<style>
	.gibt {
		min-height: 44px;
		line-height: 44px;
		font-size: 1.2rem;
		font-weight: 600;
		color: var(--text-zweit);
	}
</style>
