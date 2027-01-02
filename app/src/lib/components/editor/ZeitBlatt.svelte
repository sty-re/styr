<script lang="ts">
	/**
	 * Wie lange ein Schritt dauert und ob er von allein läuft. Aus dem
	 * Zeitplan heraus (`plan`) stehen hier auch der Platz und ob er
	 * gleichzeitig mit dem vorigen läuft.
	 */
	import { gleichzeitig_setzen, ist_gleichzeitig, schritt_aendern, stelle_von, zeit_setzen } from '#lib/rezept_bearbeiten';
	import type { RezeptEditor } from '#lib/rezept_editor.svelte';
	import { ZEIT_FAKTOR, zeit_weiter, zeit_zerlegen } from '#lib/schrittweite';
	import { zuletzt } from '#lib/zuletzt.svelte';
	import Formblatt from '../Formblatt.svelte';
	import Schalter from '../Schalter.svelte';
	import Zahlfeld from './Zahlfeld.svelte';

	let {
		editor,
		schritt,
		plan = false,
		onschliessen,
		onoeffnen
	}: {
		editor: RezeptEditor;
		schritt: string | null;
		plan?: boolean;
		onschliessen: () => void;
		/** Aus dem Zeitplan zur Seite des Schritts. */
		onoeffnen?: (id: string) => void;
	} = $props();

	const gezeigt = zuletzt(() => (schritt ? (editor.dok.schritte.find((s) => s.id === schritt) ?? null) : null));
	const s = $derived(gezeigt.wert);
	const stelle = $derived(s ? stelle_von(editor.dok, s.id) : -1);

	let einheit = $state<'s' | 'min' | 'std'>('min');
	$effect(() => {
		if (schritt) einheit = zeit_zerlegen(editor.dok.schritte.find((x) => x.id === schritt)?.dauer_s ?? null).einheit;
	});
	const zahl = $derived(s?.dauer_s == null ? null : s.dauer_s / ZEIT_FAKTOR[einheit]);

	const setzen = (wert: number | null, e = einheit) =>
		s && editor.aendern((d) => zeit_setzen(d, s.id, wert ? Math.min(30 * 86_400, Math.max(1, Math.round(wert * ZEIT_FAKTOR[e]))) : null), `zeit:${s.id}`);
	const PLAETZE = [
		['', 'Hände'],
		['herd', 'Herd'],
		['ofen', 'Ofen'],
		['kühlschrank', 'Kühlschrank']
	];
	const plaetze = $derived(s?.platz && !PLAETZE.some(([k]) => k === s.platz) && s.platz !== 'haende' ? [...PLAETZE, [s.platz, s.platz]] : PLAETZE);
</script>

<Formblatt tippen offen={schritt !== null} titel="Zeit" klein {onschliessen} onweg={gezeigt.leeren}>
	{#snippet links()}
		{#if onoeffnen && s}<button type="button" class="kopfknopf" onclick={() => onoeffnen(s.id)}>Schritt {stelle + 1}</button>{/if}
	{/snippet}
	{#snippet rechts()}
		<button type="button" class="kopfknopf fett" onclick={onschliessen}>Fertig</button>
	{/snippet}
	{#if s}
		<!-- Ein anderes Rezept bringt Zeit und Platz selbst mit. -->
		{#if !s.unterrezept}
			<Zahlfeld wert={zahl} beschriftung="Dauer" weiter={zeit_weiter(einheit)} onwert={(w) => setzen(w)}>
				<select
					class="einheit"
					aria-label="Einheit"
					value={einheit}
					onchange={(e) => {
						// Die Zahl bleibt stehen, „45 Min.“ wird „45 Sek.“
						const w = zahl;
						einheit = e.currentTarget.value as typeof einheit;
						setzen(w, einheit);
					}}
				>
					<option value="s">Sekunden</option>
					<option value="min">Minuten</option>
					<option value="std">Stunden</option>
				</select>
			</Zahlfeld>
		{/if}
		<div class="ed-schalter">
			{#if !s.unterrezept}
				<Schalter text="Läuft von allein" bind:checked={() => s.laeuft_allein, (an) => editor.aendern((d) => schritt_aendern(d, s.id, { laeuft_allein: an }))} />
			{/if}
			{#if plan && stelle > 0}
				<Schalter
					text="Gleichzeitig mit dem vorigen"
					bind:checked={() => ist_gleichzeitig(editor.dok.schritte, stelle), (an) => editor.aendern((d) => gleichzeitig_setzen(d, s.id, an))}
				/>
			{/if}
		</div>
		{#if plan && !s.unterrezept}
			<label class="ed-zeile">
				<span>Platz</span>
				<select
					value={s.platz === 'haende' ? '' : (s.platz ?? '')}
					onchange={(e) => editor.aendern((d) => schritt_aendern(d, s.id, { platz: e.currentTarget.value || null }))}
				>
					{#each plaetze as [k, n] (k)}<option value={k}>{n}</option>{/each}
				</select>
			</label>
		{/if}
		{#if s.dauer_s !== null && !s.unterrezept}
			<button
				type="button"
				class="ed-zeile ed-rot"
				onclick={() => {
					setzen(null);
					onschliessen();
				}}
			>
				<span>Entfernen</span>
			</button>
		{/if}
	{/if}
</Formblatt>

<style>
	.einheit {
		min-height: 44px;
		padding: 0 var(--raum-3);
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-size: 1.2rem;
		font-weight: 600;
		text-align-last: center;
		cursor: pointer;
	}
</style>
