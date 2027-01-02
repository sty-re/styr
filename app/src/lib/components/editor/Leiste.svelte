<script lang="ts">
	/**
	 * Alle Schritte auf einen Blick: am Telefon ein Streifen über der
	 * Seite, ab dem Tablet eine Spalte links. Vorn das Rezept selbst mit
	 * Name und Titelbild, hinten „Neuer Schritt“.
	 *
	 * Umsortiert wird durch Ziehen (lib/sortieren.ts), mit Alt und den
	 * Pfeiltasten oder über das Menü.
	 */
	import { tick } from 'svelte';
	import { fragliche_seiten } from '#lib/fraglich';
	import { schritt_verschieben } from '#lib/rezept_bearbeiten';
	import type { RezeptEditor } from '#lib/rezept_editor.svelte';
	import { pfad } from '#lib/pfad';
	import { sortierbar } from '#lib/sortieren';
	import { kurz_text } from '#lib/verben';
	import Symbol from '../Symbol.svelte';

	let {
		editor,
		rezeptId,
		titelbild,
		aktiv,
		titel_von,
		onwahl,
		onmenue,
		onansage
	}: {
		editor: RezeptEditor;
		rezeptId: string;
		titelbild: string | null;
		/** Id des Schritts, `titel` oder `neu`. */
		aktiv: string;
		/** Name eines Rezepts, das an einem Schritt steht. */
		titel_von: (id: string) => string;
		onwahl: (was: string) => void;
		onmenue: (id: string, rechteck: DOMRect) => void;
		onansage: (text: string) => void;
	} = $props();

	let wurzel: HTMLElement | undefined = $state();
	const schritte = $derived(editor.dok.schritte);
	const fraglich = $derived(new Set(fragliche_seiten(editor.dok)));
	const senkrecht = () => !!wurzel && getComputedStyle(wurzel).getPropertyValue('--senkrecht').trim() === '1';

	function sortieren(von: number, nach: number) {
		editor.aendern((d) => schritt_verschieben(d, von, nach));
		if (nach !== von && nach >= 0 && nach < schritte.length) onansage(`Schritt ${von + 1} ist jetzt Schritt ${nach + 1}`);
	}

	async function taste(e: KeyboardEvent, i: number) {
		const zurueck = e.key === 'ArrowUp' || e.key === 'ArrowLeft';
		if (!zurueck && e.key !== 'ArrowDown' && e.key !== 'ArrowRight') return;
		e.preventDefault();
		const ziel = i + (zurueck ? -1 : 1);
		if (e.altKey) {
			if (ziel < 0 || ziel >= schritte.length) return;
			sortieren(i, ziel);
			await tick();
		}
		wurzel?.querySelectorAll<HTMLElement>('[data-sortiere] button')[ziel]?.focus();
	}

	/* Der gewählte Schritt ist immer zu sehen. */
	$effect(() => {
		void aktiv;
		void schritte.length;
		void tick().then(() => wurzel?.querySelector('[aria-current]')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
	});
</script>

<nav bind:this={wurzel} class="leiste" aria-label="Schritte" data-rollt>
	<button type="button" class="teil titel" aria-current={aktiv === 'titel' ? 'step' : undefined} aria-label="{editor.dok.titel || 'Ohne Namen'}, Name und Titelbild{fraglich.has('titel') ? ', bitte nachsehen' : ''}" onclick={() => onwahl('titel')}>
		<span class="bild">
			{#if titelbild}<img src={titelbild} alt="" draggable="false" />{:else}<Symbol name="blatt" groesse="1.25em" />{/if}
			{#if fraglich.has('titel')}<span class="nachsehen"></span>{/if}
		</span>
		<span class="text name">{editor.dok.titel || 'Ohne Namen'}</span>
	</button>
	<ol
		use:sortierbar={{
			senkrecht,
			onsortiert: sortieren,
			onmenue: (i, r) => onmenue(schritte[i].id, r)
		}}
	>
		{#each schritte as s, i (s.id)}
			{@const lokal = s.bildId ? editor.foto(s.bildId) : null}
			{@const text = s.unterrezept ? titel_von(s.unterrezept.id) : kurz_text(s.text) || 'Leer'}
			<li data-sortiere>
				{#if s.abschnitt}<p class="abschnitt" aria-hidden="true">{s.abschnitt}</p>{/if}
				<button
					type="button"
					class="teil"
					aria-current={aktiv === s.id ? 'step' : undefined}
					aria-label="Schritt {i + 1}: {text}{fraglich.has(s.id) ? ', bitte nachsehen' : ''}"
					onclick={() => onwahl(s.id)}
					onkeydown={(e) => taste(e, i)}
				>
					<span class="bild">
						{#if s.bildId}
							<img src={lokal?.url ?? pfad(`/rezepte/${rezeptId}/schrittbild/${s.bildId}`)} alt="" draggable="false" />
							{#if lokal?.zustand === 'fehler'}<span class="fehlt"></span>{/if}
						{:else if s.unterrezept}<Symbol name="rezepte" groesse="1.25em" />
						{:else}{i + 1}{/if}
						{#if fraglich.has(s.id)}<span class="nachsehen"></span>{/if}
					</span>
					<span class="text">{text}</span>
				</button>
			</li>
		{/each}
	</ol>
	<button type="button" class="teil neu" aria-current={aktiv === 'neu' ? 'step' : undefined} aria-label="Neuer Schritt" onclick={() => onwahl('neu')}>
		<span class="bild"><Symbol name="plus" groesse="1.35em" /></span>
		<span class="text">Neuer Schritt</span>
	</button>
</nav>

<style>
	.leiste {
		--senkrecht: 0;
		position: relative;
		flex: none;
		display: flex;
		gap: var(--raum-1);
		overflow-x: auto;
		overscroll-behavior: contain;
		scrollbar-width: none;
		padding: var(--raum-1) calc(var(--seitenrand) - 4px) var(--raum-3);
		scroll-padding: 0 var(--seitenrand);
	}

	.leiste::-webkit-scrollbar {
		display: none;
	}

	ol {
		display: contents;
		list-style: none;
	}

	li {
		position: relative;
		transition: transform 0.18s ease-out;
	}

	li:global([data-zieht]) {
		z-index: 2;
		transition: none;
	}

	li:global([data-zieht]) .bild {
		scale: 1.12;
	}

	.teil {
		display: grid;
		place-items: center;
		flex: none;
		width: 48px;
		height: 48px;
		padding: 0;
		border: none;
		border-radius: 12px;
		background: none;
		color: var(--text-zweit);
		font: inherit;
		text-align: left;
		cursor: pointer;
		touch-action: manipulation;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
		-webkit-tap-highlight-color: transparent;
	}

	.bild {
		position: relative;
		display: grid;
		place-items: center;
		width: 40px;
		height: 40px;
		border-radius: var(--radius-klein);
		background: var(--ruhend);
		/* Das Kästchen wächst nicht mit, bei sehr großer Schrift ragte die Zahl sonst hinaus. */
		font-size: min(1em, 24px);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		transition: scale 0.15s ease-out;
	}

	/* Aus dem Fluss: Sonst zieht ein quadratisches Foto das Kästchen auf. */
	img {
		position: absolute;
		inset: 0;
		width: 100%;
		height: 100%;
		border-radius: inherit;
		object-fit: cover;
		pointer-events: none;
	}

	.neu .bild,
	.titel .bild:not(:has(img)) {
		background: none;
		color: var(--akzent);
	}

	[aria-current] .bild {
		outline: 3px solid var(--akzent);
		outline-offset: 1px;
		color: var(--text);
	}

	.neu[aria-current] .bild,
	.titel[aria-current] .bild:not(:has(img)) {
		background: var(--akzent-leise);
		color: var(--akzent);
	}

	.fehlt,
	.nachsehen {
		position: absolute;
		top: -3px;
		right: -3px;
		width: 12px;
		height: 12px;
		border-radius: 50%;
		background: var(--schwere-kritisch-flaeche);
		box-shadow: 0 0 0 2px var(--grund);
	}

	.nachsehen {
		background: var(--schwere-warnung-flaeche);
	}

	/* Am Telefon steht der Text auf der Seite darunter. */
	.text,
	.abschnitt {
		display: none;
	}

	@media (min-width: 768px) and (min-height: 500px) {
		.leiste {
			--senkrecht: 1;
			flex-direction: column;
			gap: 2px;
			width: 232px;
			overflow: hidden auto;
			padding: max(var(--raum-4), env(safe-area-inset-top)) var(--raum-3) var(--raum-6);
			border-right: 0.5px solid var(--linie);
			scroll-padding: var(--raum-4) 0;
		}

		ol {
			display: flex;
			flex-direction: column;
			gap: 2px;
			margin: 0;
			padding: 0;
		}

		.teil {
			display: flex;
			align-items: center;
			gap: var(--raum-3);
			width: 100%;
			height: auto;
			min-height: 58px;
			padding: 7px var(--raum-2);
			border-radius: var(--radius-innen);
			color: var(--text);
			line-height: 1.25;
		}

		.teil:hover {
			background: var(--linse);
		}

		.bild {
			flex: none;
			width: 54px;
			height: 44px;
			color: var(--text-zweit);
		}

		.text {
			display: -webkit-box;
			-webkit-box-orient: vertical;
			-webkit-line-clamp: 2;
			line-clamp: 2;
			min-width: 0;
			overflow: hidden;
			overflow-wrap: anywhere;
			hyphens: auto;
			font-size: var(--hinweis);
		}

		.name {
			font-size: var(--titel-3);
			font-weight: 700;
			letter-spacing: -0.01em;
		}

		.abschnitt {
			display: block;
			padding: var(--raum-3) var(--raum-2) var(--raum-1);
			font-size: var(--unterzeile);
			font-weight: 600;
			color: var(--text-zweit);
			overflow-wrap: anywhere;
		}

		.neu {
			color: var(--akzent);
		}

		/* Hier trägt die Zeile die Auswahl, nicht ein Ring um das Bild. */
		.teil[aria-current] {
			background: var(--akzent-leise);
		}

		[aria-current] .bild {
			outline: none;
		}

		.neu[aria-current] .bild,
		.titel[aria-current] .bild:not(:has(img)) {
			background: none;
		}
	}

	@media (min-width: 1100px) and (min-height: 500px) {
		.leiste {
			width: 288px;
		}
	}
</style>
