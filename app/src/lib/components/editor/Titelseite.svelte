<script lang="ts">
	/** Das Rezept selbst: Name, Titelbild, Portionen und die Zutaten, die zu keinem Schritt gehören. */
	import { ist_fraglich } from '#lib/fraglich';
	import { menge_zeigen } from '#lib/menge';
	import { HOECHSTENS } from '#lib/rezept_dokument';
	import type { RezeptEditor } from '#lib/rezept_editor.svelte';
	import Symbol from '../Symbol.svelte';
	import Foto from './Foto.svelte';
	import Fotowahl from './Fotowahl.svelte';
	import Portionenzahl from './Portionenzahl.svelte';
	import Satzfeld from './Satzfeld.svelte';
	import Stimmt from './Stimmt.svelte';
	import type { Zutatwahl } from './ZutatBlatt.svelte';

	let {
		editor,
		titelbild,
		onbild,
		onbildweg,
		onzutat,
		onweiter
	}: {
		editor: RezeptEditor;
		titelbild: string | null;
		onbild: (daten: Blob) => void;
		onbildweg: () => void;
		onzutat: (wahl: Zutatwahl) => void;
		onweiter: () => void;
	} = $props();

	let feld: Satzfeld | undefined = $state();
	let wahl: Fotowahl | undefined = $state();
	export const fokus = () => feld?.fokus();
	export const foto_nehmen = (datei: Blob) => wahl?.nehmen(datei);
</script>

<div class="titelseite" class:mit-foto={!!titelbild}>
	{#if titelbild}
		<div class="fotospalte">
			<Foto adresse={titelbild} lokal={editor.foto(editor.dok.bildId)} beschreibung="Titelbild" onfoto={onbild} onweg={onbildweg} onnochmal={() => editor.foto_nochmal(editor.dok.bildId)} />
		</div>
	{/if}
	<div>
		<div class="name">
			<Satzfeld
				bind:this={feld}
				gross
				wert={editor.dok.titel}
				beschriftung="Name des Rezepts"
				platzhalter="Name"
				hoechstens={HOECHSTENS.titel}
				oninput={(titel) => editor.aendern((d) => ({ ...d, titel }), 'titel')}
				onverlassen={() => editor.gruppe_beenden()}
				onenter={onweiter}
			/>
			<Stimmt {editor} was="titel" name="Name" satz />
		</div>
		<div class:ed-fraglich={ist_fraglich(editor.dok, 'portionen')}>
			<div class="ed-zeile">
				<span>Portionen</span>
				<Portionenzahl wert={editor.dok.portionen} onwert={(portionen) => editor.aendern((d) => ({ ...d, portionen }), 'portionen')} />
			</div>
			<Stimmt {editor} was="portionen" name="Portionen" />
		</div>
		<ul class="ed-zeilen" aria-label="Zutaten ohne Schritt">
			{#each editor.dok.zutaten as z (z.id)}
				<li class:ed-fraglich={ist_fraglich(editor.dok, z.id)}>
					<button type="button" class="ed-zeile" onclick={() => onzutat({ schritt: null, id: z.id })}>
						<span>{z.name}{#if z.ersatz}<span class="ed-klein">oder {z.ersatz}</span>{/if}</span>
						<span class="ed-wert">{z.einheit === 'Stück' ? menge_zeigen(z.menge, null) : menge_zeigen(z.menge, z.einheit)}</span>
					</button>
					<Stimmt {editor} was={z.id} name={z.name} />
				</li>
			{/each}
		</ul>
		<div class="ed-aktionen">
			<button type="button" class="ed-aktion" onclick={() => onzutat({ schritt: null, id: null })}><Symbol name="plus" groesse="1.15em" />Zutat</button>
			{#if !titelbild}<button type="button" class="ed-aktion" onclick={(e) => wahl?.oeffnen(e.currentTarget)}><Symbol name="foto" groesse="1.25em" />Foto</button>{/if}
		</div>
	</div>
</div>
<Fotowahl bind:this={wahl} onfoto={onbild} />

<style>
	.titelseite {
		width: 100%;
		max-width: 40rem;
	}

	.fotospalte {
		margin-bottom: var(--raum-4);
	}

	.name {
		padding-bottom: var(--raum-4);
	}

	@container (min-width: 620px) {
		.mit-foto {
			display: grid;
			grid-template-columns: 1fr 1fr;
			gap: var(--raum-6);
			align-items: start;
			max-width: 68rem;
		}

		.fotospalte {
			--fotohoehe: clamp(16rem, 58vh, 32rem);
			margin: 0;
		}
	}
</style>
