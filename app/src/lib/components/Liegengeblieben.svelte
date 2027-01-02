<script lang="ts">
	/**
	 * Was zu diesem Rezept im Gerät liegt und nicht von selbst hochgeht
	 * (lib/rezept_leitung.ts › Liegen geblieben): übernehmen oder verwerfen.
	 * Für Editor und Aufnahme. Die Seite ruft `nachsehen()`, wenn sie
	 * aufgeht oder wieder zu sehen ist.
	 */
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { angebote, verwerfen, type Angebot } from '#lib/rezept_leitung';
	import Aktionsblatt from './Aktionsblatt.svelte';

	let {
		wer,
		rezept,
		nur_aufnahmen = false,
		nehmen
	}: { wer: string; rezept: string; nur_aufnahmen?: boolean; nehmen: (a: Angebot) => Promise<'da' | 'weg' | 'netz'> } = $props();

	let liegt = $state.raw<Angebot[]>([]);
	let wegwerfen = $state<Angebot | null>(null);
	export async function nachsehen() {
		liegt = await angebote(wer, rezept, nur_aufnahmen);
	}
	const INZWISCHEN = 'Daran ging es inzwischen in einem anderen Tab weiter. Hier steht der jetzige Stand.';
	async function uebernehmen(a: Angebot) {
		const e = await nehmen(a);
		if (e === 'weg') hinweis_zeigen({ text: INZWISCHEN }, 5000);
		else if (e === 'netz') hinweis_zeigen({ text: 'Dafür fehlt gerade die Verbindung. Die Änderungen bleiben hier liegen.' }, 5000);
		await nachsehen();
	}
	async function weg() {
		const a = wegwerfen!;
		wegwerfen = null;
		if (!(await verwerfen(a))) hinweis_zeigen({ text: INZWISCHEN }, 5000);
		await nachsehen();
	}
	const uhrzeit = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
	const mit_tag = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
	const wann = (a: Angebot) => (new Date(a.wann).toDateString() === new Date().toDateString() ? uhrzeit : mit_tag).format(a.wann);
</script>

{#each liegt as a (a.id)}
	<div class="liegt">
		<p>Nicht gesicherte Änderungen von {wann(a)}{#if a.grund}. {a.grund}{/if}</p>
		<button type="button" onclick={() => uebernehmen(a)}>Übernehmen</button>
		<button type="button" class="rot" onclick={() => (wegwerfen = a)}>Verwerfen</button>
	</div>
{/each}

<Aktionsblatt
	offen={wegwerfen !== null}
	nachricht={wegwerfen ? `Änderungen von ${wann(wegwerfen)} verwerfen? Das lässt sich nicht zurücknehmen.` : ''}
	aktionen={[{ text: 'Verwerfen', zerstoerend: true, tun: weg }]}
	onabbrechen={() => (wegwerfen = null)}
/>

<style>
	.liegt {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		column-gap: var(--raum-5);
		margin-bottom: var(--raum-4);
		border-bottom: 0.5px solid var(--linie-stark);
	}

	p {
		flex: 1 0 100%;
		font-size: var(--hinweis);
	}

	button {
		min-height: 48px;
		padding: 0;
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-size: 1.06rem;
		font-weight: 600;
		cursor: pointer;
	}

	.rot {
		color: var(--schwere-kritisch);
	}
</style>
