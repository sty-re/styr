<script lang="ts">
	/**
	 * „Rezept abfotografieren“: bis zu fünf Seiten sammeln, dann lesen
	 * lassen. Verkleinert wird gleich bei der Auswahl. Die Fotos bleiben
	 * hier, bis das Rezept da ist: Geht das Lesen schief, muss niemand noch
	 * einmal fotografieren. Styr selbst speichert sie nicht.
	 */
	import { onDestroy } from 'svelte';
	import { bild_verkleinern } from '#lib/bild';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import Blatt from '../Blatt.svelte';
	import Symbol from '../Symbol.svelte';

	let {
		offen,
		hinweis,
		onlesen,
		onschliessen
	}: {
		offen: boolean;
		/** Wohin die Fotos gehen, nur beim ersten Mal. */
		hinweis: string | null;
		onlesen: (fotos: Blob[]) => void;
		onschliessen: () => void;
	} = $props();

	const HOECHSTENS = 5;
	/** Feiner als ein Foto fürs Rezept: Auch das Kleingedruckte soll lesbar bleiben. */
	const LANGE_KANTE = 2200;

	let seiten = $state.raw<{ url: string; daten: Blob }[]>([]);
	let rechnet = $state(0);
	let kamera: HTMLInputElement | undefined = $state();
	let mediathek: HTMLInputElement | undefined = $state();
	const mit_finger = $derived(offen && typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches);
	const platz = $derived(HOECHSTENS - seiten.length - rechnet);

	async function dazu(e: Event & { currentTarget: HTMLInputElement }) {
		const dateien = [...(e.currentTarget.files ?? [])];
		e.currentTarget.value = '';
		if (dateien.length > platz) hinweis_zeigen({ text: `Mehr als ${HOECHSTENS} Seiten gehen nicht auf einmal.` });
		// Der Reihe nach: So bleiben die Seiten in ihrer Ordnung, und ein Telefon hält nur ein großes Foto auf einmal.
		const neue = dateien.slice(0, platz);
		rechnet += neue.length;
		for (const datei of neue) {
			try {
				const daten = await bild_verkleinern(datei, LANGE_KANTE, 0.85);
				seiten = [...seiten, { url: URL.createObjectURL(daten), daten }];
			} catch {
				hinweis_zeigen({ text: 'Dieses Bild lässt sich nicht lesen.' });
			}
			rechnet--;
		}
	}
	function weg(i: number) {
		URL.revokeObjectURL(seiten[i].url);
		seiten = seiten.toSpliced(i, 1);
	}
	/** Das Rezept ist da, die Seiten werden nicht mehr gebraucht. */
	export function leeren() {
		for (const s of seiten) URL.revokeObjectURL(s.url);
		seiten = [];
	}
	onDestroy(leeren);
</script>

{#snippet waehlen(voll: boolean)}
	{#if mit_finger}
		<button type="button" class={voll ? 'ed-voll' : 'ed-aktion'} onclick={() => kamera?.click()}>{voll ? 'Foto aufnehmen' : 'Noch eine Seite'}</button>
	{/if}
	<button type="button" class={voll && !mit_finger ? 'ed-voll' : 'ed-aktion'} onclick={() => mediathek?.click()}>{mit_finger ? 'Aus der Mediathek' : seiten.length > 0 ? 'Weitere Dateien' : 'Dateien wählen'}</button>
{/snippet}

<Blatt {offen} klein titel="Rezept abfotografieren" {onschliessen}>
	{#snippet links()}<button type="button" class="kopfknopf" onclick={onschliessen}>Abbrechen</button>{/snippet}
	{#if seiten.length > 0}
		<ul aria-label="Seiten">
			{#each seiten as s, i (s.url)}
				<li>
					<img src={s.url} alt="Seite {i + 1}" />
					<button type="button" aria-label="Seite {i + 1} entfernen" onclick={() => weg(i)}><span><Symbol name="kreuz" groesse="0.85rem" /></span></button>
				</li>
			{/each}
		</ul>
	{/if}
	{#if hinweis}<p class="wohin">{hinweis}</p>{/if}
	{#if seiten.length === 0}
		<div class="knoepfe">{@render waehlen(true)}</div>
	{:else}
		{#if platz > 0}<div class="mehr">{@render waehlen(false)}</div>{/if}
		<div class="knoepfe"><button type="button" class="ed-voll" disabled={rechnet > 0} onclick={() => onlesen(seiten.map((s) => s.daten))}>Lesen</button></div>
	{/if}
</Blatt>
<input bind:this={kamera} class="versteckt" type="file" accept="image/*" capture="environment" onchange={dazu} aria-label="Seite aufnehmen" />
<input bind:this={mediathek} class="versteckt" data-seiten type="file" accept="image/*" multiple onchange={dazu} aria-label="Seiten wählen" />

<style>
	ul {
		display: flex;
		gap: var(--raum-3);
		margin: 0 calc(-1 * var(--seitenrand));
		padding: var(--raum-2) var(--seitenrand);
		overflow-x: auto;
		list-style: none;
		scrollbar-width: none;
	}

	li {
		position: relative;
		flex: none;
	}

	img {
		display: block;
		height: 200px;
		max-width: 260px;
		object-fit: cover;
		border-radius: var(--radius-klein);
	}

	li button {
		position: absolute;
		top: 0;
		right: 0;
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		border: none;
		background: none;
		cursor: pointer;
	}

	/* Immer dunkel, auch im dunklen Aussehen: Die Seiten sind meistens weiß. */
	li button span {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 50%;
		background: rgb(0 0 0 / 0.7);
		color: rgb(255 255 255);
	}

	.wohin {
		padding: var(--raum-3) 0 var(--raum-2);
		font-size: 1.12rem;
		line-height: 1.4;
	}

	.mehr {
		display: flex;
		flex-wrap: wrap;
		gap: 0 var(--raum-5);
		padding-top: var(--raum-2);
	}

	.knoepfe {
		display: flex;
		flex-direction: column;
		align-items: stretch;
		gap: var(--raum-2);
		padding-top: var(--raum-3);
	}

	.knoepfe :global(.ed-aktion) {
		justify-content: center;
		font-size: 1.12rem;
	}

	.ed-voll:disabled {
		opacity: 0.5;
	}
</style>
