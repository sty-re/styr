<script lang="ts">
	/**
	 * Geteilte Ansicht für Rezepte (2026-12-05, seit dem Abend wie die
	 * Kunden in der Torterei).
	 *
	 * split-views.md › Best practices: „Persistently highlight the current
	 * selection in each column“. Auf breiten Bildschirmen steht die Liste
	 * immer links – auch auf /rezepte selbst, dann zeigt rechts die
	 * Übersicht, was heute geht. Ein anderes Rezept ist ein Tipp, kein
	 * „‹ Rezepte“ und zurück. Die gewählte Zeile ist in der Akzentfarbe
	 * gefüllt, darunter steht wie bei den Kunden eine zweite Zeile: „alles
	 * da“ oder was fehlt.
	 *
	 * Die Spalte erscheint ab 1100 px – Seitenleiste (240) plus Spalte
	 * (320) plus ein Rezept, das noch lesbar bleibt. Am iPad hochkant und
	 * am iPhone bleibt es ein Stapel: Liste, Tipp, Rezept.
	 *
	 * Am Mac blättern ↑ und ↓ durch die Rezepte, solange kein Feld den
	 * Fokus hat (keyboards.md: „Support standard keyboard navigation“).
	 *
	 * Neue Rezepte kommen seit 2026-12-06 über das „+“ im Spaltenkopf,
	 * wie in Notizen – vorher stand rechts ein Eingabefeld, das wie eine
	 * zweite Suche aussah. Der Dialog hängt hier, weil das „+“ auch auf
	 * der Seite eines Rezepts steht (lib/neues_rezept.svelte.ts).
	 */
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { pfad } from '#lib/pfad';
	import Symbol from '#lib/components/Symbol.svelte';
	import Eingabedialog from '#lib/components/Eingabedialog.svelte';
	import {
		neues_rezept,
		neues_rezept_anlegen,
		neues_rezept_oeffnen,
		neues_rezept_schliessen
	} from '#lib/neues_rezept.svelte';

	let { data, children } = $props();
	const offen = $derived(page.params.id ?? null);

	let suche = $state('');
	const norm = (t: string) => t.toLocaleLowerCase('de').normalize('NFD').replace(/[̀-ͯ]/g, '');
	const treffer = $derived(
		suche.trim() ? data.spalte.filter((r) => norm(r.titel).includes(norm(suche.trim()))) : data.spalte
	);
	const buchstabe = (t: string) => {
		const b = norm(t.trim()).charAt(0).toLocaleUpperCase('de');
		return /[A-Z]/.test(b) ? b : '#';
	};
	const gruppen = $derived.by(() => {
		if (data.spalte.length < 12 || suche.trim()) return [['', treffer] as const];
		const m = new Map<string, typeof treffer>();
		for (const r of treffer) {
			const b = buchstabe(r.titel);
			if (!m.has(b)) m.set(b, []);
			m.get(b)!.push(r);
		}
		return [...m.entries()];
	});

	function taste(e: KeyboardEvent) {
		if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
		if (e.metaKey || e.ctrlKey || e.altKey || !window.matchMedia('(min-width: 1100px)').matches) return;
		const ziel = e.target as HTMLElement | null;
		if (ziel?.closest('input, textarea, select, [contenteditable], dialog')) return;
		if (document.querySelector('dialog[open]')) return;
		const liste = treffer;
		if (liste.length === 0) return;
		const i = liste.findIndex((r) => r.id === offen);
		const n = e.key === 'ArrowDown' ? (i < 0 ? 0 : Math.min(i + 1, liste.length - 1)) : i < 0 ? 0 : Math.max(i - 1, 0);
		if (n === i) return;
		e.preventDefault();
		const zielPfad = pfad(`/rezepte/${liste[n].id}`);
		void goto(zielPfad, { replace: offen !== null }).then(() =>
			document.querySelector(`.spalte a[href="${zielPfad}"]`)?.scrollIntoView({ block: 'nearest' })
		);
	}
</script>

<svelte:window onkeydown={taste} />

<div class="geteilt">
	<nav class="spalte" aria-label="Alle Rezepte">
		<div class="spaltenkopf">
			<span class="titelzeile">
				<a class="kopf" href={pfad('/rezepte')} aria-current={offen === null ? 'page' : undefined}>Rezepte</a>
				<span class="anzahl">{data.spalte.length}</span>
			</span>
			<a class="neu" aria-label="Beim Kochen aufnehmen" title="Beim Kochen aufnehmen" href={pfad('/rezepte/aufnehmen')}><Symbol name="aufnehmen" groesse="1.35em" /></a>
			<button type="button" class="neu" aria-label="Neues Rezept" title="Neues Rezept" onclick={neues_rezept_oeffnen}>
				<Symbol name="plus" groesse="1.35em" />
			</button>
		</div>
		{#if data.spalte.length >= 6}
			<label class="suche">
				<Symbol name="suche" groesse="1.1em" />
				<span class="nur-vorlesen">Rezepte durchsuchen</span>
				<input type="search" bind:value={suche} placeholder="Suchen" autocomplete="off" />
			</label>
		{/if}
		{#if suche.trim() && treffer.length === 0}
			<p class="leer">Kein Rezept mit „{suche.trim()}“.</p>
		{/if}
		{#each gruppen as [kopf, rezepte] (kopf)}
			{#if kopf}<h3>{kopf}</h3>{/if}
			<ul>
				{#each rezepte as r (r.id)}
					<li>
						<a href={pfad(`/rezepte/${r.id}`)} aria-current={r.id === offen ? 'page' : undefined}>
							{#if r.hatBild}
								<img src={pfad(`/rezepte/${r.id}/bild`)} alt="" loading="lazy" />
							{:else}
								<span class="ohne-bild" aria-hidden="true"><Symbol name="rezepte" groesse="1.1em" /></span>
							{/if}
							<span class="text">
								<span class="name">{r.titel}</span>
								{#if r.hinweis}
									<span class="hinweis" class:fehlt={r.hinweis.fehlt}>{r.hinweis.text}</span>
								{/if}
							</span>
						</a>
					</li>
				{/each}
			</ul>
		{/each}
		{#if data.entwuerfe.length > 0 && !suche.trim()}
			<h3>Entwürfe</h3>
			<ul>
				{#each data.entwuerfe as r (r.id)}
					<li>
						<a href={pfad(r.weg)} aria-current={r.id === offen ? 'page' : undefined}>
							{#if r.hatBild}
								<img src={pfad(`/rezepte/${r.id}/bild`)} alt="" loading="lazy" />
							{:else}
								<span class="ohne-bild" aria-hidden="true"><Symbol name="rezepte" groesse="1.1em" /></span>
							{/if}
							<span class="text"><span class="name">{r.titel || 'Ohne Titel'}</span></span>
						</a>
					</li>
				{/each}
			</ul>
		{/if}
	</nav>
	<div class="inhalt" class:uebersicht={offen === null}>{@render children()}</div>
</div>

<Eingabedialog
	offen={neues_rezept.offen}
	titel="Neues Rezept"
	text={neues_rezept.holt
		? `Rezept wird von ${neues_rezept.holt} geholt …`
		: 'Ein Name – oder der Link zu einem Rezept im Netz, dann holt Styr alles von dort.'}
	fehler={neues_rezept.fehler}
	platzhalter="Name oder Link"
	aktion={neues_rezept.holt ? 'Holt …' : 'Anlegen'}
	beschaeftigt={neues_rezept.beschaeftigt}
	pflicht
	onsichern={neues_rezept_anlegen}
	onschliessen={neues_rezept_schliessen}
/>

<style>
	.geteilt {
		flex: 1;
		display: flex;
		flex-direction: column;
	}

	.spalte {
		display: none;
	}

	.inhalt {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}

	@media (min-width: 1100px) {
		.geteilt {
			display: grid;
			grid-template-columns: 320px 1fr;
			align-items: start;
		}

		.spalte {
			display: block;
			position: sticky;
			top: 0;
			height: 100dvh;
			overflow-y: auto;
			overscroll-behavior: contain;
			padding: max(var(--raum-5), env(safe-area-inset-top)) var(--raum-3) var(--raum-6);
			/* Seit 2026-12-10 ohne eigene Fläche: Die Spalte liegt auf
			   demselben Grund wie das Rezept, getrennt nur durch die dünne
			   Linie (split-views.md: „Prefer the thin divider style“). Nur
			   die Seitenleiste hat einen eigenen Grund, wie in Mail und
			   Notizen. */
			border-right: 0.5px solid var(--linie);
		}

		/* Die schmale Titelleiste des Rezepts reicht mit ihrem Grund bis
		   an den Rand; hier soll sie an der Spalte enden. */
		.inhalt {
			overflow-x: clip;
			min-height: 100dvh;
		}

		/* Neben der Liste braucht das Rezept kein „‹ Rezepte“ – wie in
		   geteilten Ansichten von iPadOS. Der Platz bleibt, damit
		   „Bearbeiten“ nicht springt. */
		.inhalt :global(.leiste .zurueck) {
			visibility: hidden;
		}
	}

	.spaltenkopf {
		display: flex;
		align-items: center;
		gap: var(--raum-2);
		padding: 0 0 var(--raum-2) var(--raum-2);
	}

	.kopf {
		font-size: var(--titel-2, 1.375rem);
		font-weight: 700;
		color: var(--text);
		text-decoration: none;
	}

	.titelzeile {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: baseline;
		gap: var(--raum-2);
	}

	.anzahl {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	/* Wie das „+“ der Torterei-Kunden: nur das Zeichen, in der
	   Akzentfarbe, mit voller Trefffläche (buttons.md). */
	.neu {
		flex: 0 0 auto;
		display: grid;
		place-items: center;
		width: var(--treffflaeche);
		height: var(--treffflaeche);
		padding: 0;
		border: none;
		border-radius: var(--radius-rund);
		background: none;
		color: var(--akzent);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.neu:hover {
		background: var(--akzent-leise);
	}

	.neu:active {
		opacity: 0.6;
	}

	.suche {
		display: flex;
		align-items: center;
		gap: var(--raum-2);
		margin: 0 var(--raum-1) var(--raum-3);
		padding: 0 var(--raum-3);
		min-height: 34px;
		border-radius: var(--radius-klein);
		background: var(--ruhend);
		color: var(--text-zweit);
	}

	.suche input {
		flex: 1;
		min-width: 0;
		min-height: 34px;
		border: none;
		background: none;
		outline: none;
		color: var(--text);
		font: inherit;
		font-size: var(--unterzeile);
	}

	.leer {
		padding: var(--raum-2) var(--raum-3);
		color: var(--text-zweit);
		font-size: var(--unterzeile);
	}

	h3 {
		font-size: var(--fussnote);
		font-weight: 600;
		color: var(--text-zweit);
		padding: var(--raum-3) var(--raum-3) var(--raum-1);
	}

	ul {
		list-style: none;
		margin: 0;
		padding: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	li a {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		min-height: 52px;
		padding: 6px var(--raum-2);
		border-radius: var(--radius);
		text-decoration: none;
		color: var(--text);
		-webkit-tap-highlight-color: transparent;
	}

	li a:hover:not([aria-current]) {
		background: var(--linse);
	}

	/* Die gewählte Zeile bleibt markiert (split-views.md: „persistently
	   highlight the current selection“), seit 2026-12-10 grau mit
	   normaler Schrift wie in Mail und Notizen. Gefüllt im Akzent ist
	   sie nur, solange die Liste den Fokus der Tastatur hat
	   (focus-and-selection.md). Vorher war sie immer gefüllt; im Dunkeln
	   leuchtete das helle Petrol als großer Block. */
	li a[aria-current] {
		background: var(--auswahl);
	}

	.spalte:has(:focus-visible) li a[aria-current] {
		background: var(--akzent);
		color: var(--text-auf-akzent);
	}

	.spalte:has(:focus-visible) li a[aria-current] .hinweis {
		color: inherit;
		opacity: 0.85;
	}

	img,
	.ohne-bild {
		flex: 0 0 auto;
		width: 40px;
		height: 40px;
		border-radius: 8px;
		object-fit: cover;
		background: var(--ruhend);
	}

	.ohne-bild {
		display: grid;
		place-items: center;
		color: var(--text-dritt);
	}

	.text {
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 1px;
	}

	.name,
	.hinweis {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.name {
		font-weight: 500;
	}

	.hinweis {
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	/* Was fehlt, steht seit 2026-12-06 in der Akzentfarbe statt in
	   Orange – wie die Kacheln rechts. */
	.hinweis.fehlt {
		color: var(--akzent);
	}
</style>
