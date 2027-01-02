<script lang="ts">
	/** Hitze: am Herd eine Stufe, im Ofen Grad mit Betriebsart. */
	import { untrack } from 'svelte';
	import { hitze_setzen } from '#lib/rezept_bearbeiten';
	import type { RezeptEditor } from '#lib/rezept_editor.svelte';
	import { grad_weiter } from '#lib/schrittweite';
	import { zuletzt } from '#lib/zuletzt.svelte';
	import Formblatt from '../Formblatt.svelte';
	import Symbol from '../Symbol.svelte';
	import Zahlfeld from './Zahlfeld.svelte';

	let { editor, schritt, onschliessen }: { editor: RezeptEditor; schritt: string | null; onschliessen: () => void } = $props();

	const gezeigt = zuletzt(() => (schritt ? (editor.dok.schritte.find((s) => s.id === schritt) ?? null) : null));
	const s = $derived(gezeigt.wert);

	const STUFEN = [
		['kleine Hitze', 'klein'],
		['mittlere Hitze', 'mittel'],
		['starke Hitze', 'stark']
	];
	const ARTEN = ['Umluft', 'Ober-/Unterhitze'];

	let ofen = $state(false);
	$effect(() => {
		if (!schritt) return;
		// Nur beim Öffnen: Solange jemand die Grad neu tippt oder zuerst die Betriebsart wählt, bleibt er im Ofen.
		const da = untrack(() => editor.dok.schritte.find((x) => x.id === schritt));
		ofen = da?.grad != null || ARTEN.includes(da?.hitze ?? '') || (da?.platz === 'ofen' && !da.hitze);
	});
	const setzen = (grad: number | null, hitze: string | null, gruppe?: string) =>
		s && editor.aendern((d) => hitze_setzen(d, s.id, { grad, hitze }), gruppe && `hitze:${s.id}`);
</script>

{#snippet wahl(text: string, an: boolean, tun: () => void)}
	<button type="button" class="ed-zeile" role="radio" aria-checked={an} onclick={tun}>
		<span>{text}</span>{#if an}<span class="haken"><Symbol name="haken" groesse="1.1em" /></span>{/if}
	</button>
{/snippet}

<Formblatt offen={schritt !== null} titel="Hitze" klein {onschliessen} onweg={gezeigt.leeren}>
	{#snippet rechts()}
		<button type="button" class="kopfknopf fett" onclick={onschliessen}>Fertig</button>
	{/snippet}
	{#if s}
		<div class="wo" role="radiogroup" aria-label="Wo">
			<button type="button" role="radio" aria-checked={!ofen} onclick={() => (ofen = false)}>Herd</button>
			<button type="button" role="radio" aria-checked={ofen} onclick={() => (ofen = true)}>Ofen</button>
		</div>
		{#if ofen}
			<Zahlfeld
				wert={s.grad}
				ganz
				beschriftung="Temperatur in Grad"
				weiter={grad_weiter}
				onwert={(g) => setzen(g === null ? null : Math.min(500, g), s.grad === null && STUFEN.some(([h]) => h === s.hitze) ? null : s.hitze, 'grad')}
			>
				<span class="grad">°C</span>
			</Zahlfeld>
			<div role="radiogroup" aria-label="Betriebsart">
				{#each ARTEN as a (a)}{@render wahl(a, s.hitze === a, () => setzen(s.grad, s.hitze === a ? null : a))}{/each}
			</div>
		{:else}
			<div role="radiogroup" aria-label="Stufe">
				{#each STUFEN as [wert, text] (wert)}{@render wahl(text, s.grad === null && s.hitze === wert, () => setzen(null, wert))}{/each}
			</div>
		{/if}
		{#if s.grad !== null || s.hitze}
			<button
				type="button"
				class="ed-zeile ed-rot"
				onclick={() => {
					setzen(null, null);
					onschliessen();
				}}
			>
				<span>Entfernen</span>
			</button>
		{/if}
	{/if}
</Formblatt>

<style>
	.wo {
		display: flex;
		justify-content: center;
		gap: var(--raum-6);
		padding-bottom: var(--raum-2);
	}

	.wo button {
		min-height: 44px;
		padding: 0 var(--raum-2);
		border: none;
		border-bottom: 3px solid transparent;
		border-radius: 0;
		background: none;
		color: var(--text-zweit);
		font: inherit;
		font-size: 1.2rem;
		font-weight: 600;
		cursor: pointer;
	}

	.wo button[aria-checked='true'] {
		border-bottom-color: var(--akzent);
		color: var(--text);
	}

	.haken {
		display: flex;
		color: var(--akzent);
	}

	.grad {
		min-height: 44px;
		line-height: 44px;
		font-size: 1.2rem;
		font-weight: 600;
		color: var(--text-zweit);
	}
</style>
