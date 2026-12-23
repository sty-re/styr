<script lang="ts">
	/** Ersetzt die Knöpfe unten, solange jemand spricht oder das Gesprochene aufgeschrieben wird. */
	import type { Mikrofon } from '#lib/mikrofon.svelte';

	let { mikrofon, onfertig, onabbrechen }: { mikrofon: Mikrofon; onfertig: () => void; onabbrechen: () => void } = $props();

	const zeit = $derived(`${Math.floor(mikrofon.sekunden / 60)}:${String(mikrofon.sekunden % 60).padStart(2, '0')}`);
</script>

<footer aria-label="Aufnahme">
	<button type="button" class="ed-aktion" onclick={onabbrechen}>Abbrechen</button>
	{#if mikrofon.zustand === 'hoert'}
		<span class="pegel" aria-hidden="true">{#each mikrofon.pegel as p, i (i)}<i style:height="{Math.max(8, p * 100)}%"></i>{/each}</span>
		<span class="zeit" role="timer" aria-label="Aufnahme läuft">{zeit}</span>
		<button type="button" class="ed-voll" onclick={onfertig}>Fertig</button>
	{:else}
		<span class="schreibt" role="status">{mikrofon.zustand === 'fragt' ? '' : 'Wird aufgeschrieben …'}</span>
	{/if}
</footer>

<style>
	footer {
		grid-area: fuss;
		display: flex;
		align-items: center;
		gap: var(--raum-4);
		min-height: 56px;
		padding: var(--raum-2) max(var(--seitenrand), env(safe-area-inset-right)) max(var(--raum-4), env(safe-area-inset-bottom)) max(var(--seitenrand), env(safe-area-inset-left));
	}

	.pegel {
		flex: 1;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: 3px;
		height: 40px;
		min-width: 0;
		overflow: hidden;
	}

	i {
		flex: none;
		width: 3px;
		border-radius: 2px;
		background: var(--akzent);
	}

	.zeit {
		font-family: var(--schrift-menge);
		font-size: 1.2rem;
		font-weight: 650;
		font-variant-numeric: tabular-nums;
	}

	.schreibt {
		flex: 1;
		min-height: 56px;
		display: flex;
		align-items: center;
		color: var(--text-zweit);
		font-size: 1.12rem;
	}

	@media (min-width: 768px) {
		footer {
			padding: var(--raum-3) var(--raum-5) var(--raum-5);
		}

		.pegel {
			flex: 0 1 12rem;
		}
	}

	@media (min-width: 1100px) {
		footer {
			padding-inline: var(--raum-6);
		}
	}
</style>
