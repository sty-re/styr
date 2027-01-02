<script lang="ts">
	/**
	 * Frühere Stände: ansehen, was sich unterscheidet, benennen,
	 * zurückholen. Beim Zurückholen wird der jetzige Stand selbst eine
	 * Fassung, es geht also nichts verloren.
	 */
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { keine_verbindung } from '#lib/netz';
	import type { Rezeptdokument } from '#lib/rezept_dokument';
	import type { RezeptEditor, Scheitern } from '#lib/rezept_editor.svelte';
	import type { Editorleitung, Fassungszeile } from '#lib/rezept_leitung';
	import { kopf_vergleichen, schritte_vergleichen, zutaten_vergleichen, worte_vergleichen, type Angabe, type Wortteil } from '#lib/rezept_unterschied';
	import Formblatt from '../Formblatt.svelte';
	import Symbol from '../Symbol.svelte';

	let {
		editor,
		leitung,
		offen,
		titel_von,
		onschliessen
	}: { editor: RezeptEditor; leitung: Editorleitung; offen: boolean; titel_von: (id: string) => string; onschliessen: () => void } = $props();

	let liste = $state<Fassungszeile[] | null>(null);
	let gewaehlt = $state<Fassungszeile | null>(null);
	let inhalt = $state<Rezeptdokument | null>(null);
	let holt = $state(false);

	/** Ging es nicht, steht unten, warum. */
	function gescheitert(a: Scheitern) {
		if (a.art === 'netz') keine_verbindung();
		else hinweis_zeigen({ text: a.art === 'abgemeldet' ? 'Du bist nicht mehr angemeldet.' : a.art === 'fehlt' ? 'Dieses Rezept gibt es nicht mehr.' : a.fehler });
	}

	$effect(() => {
		if (!offen) return;
		gewaehlt = null;
		inhalt = null;
		// Erst sichern: Sonst fehlte der Stand, den diese Bearbeitung ablöst.
		void editor.sichern().then(async () => {
			const a = await leitung.fassungen();
			if (a.art === 'da') liste = a.liste;
			else {
				gescheitert(a);
				onschliessen();
			}
		});
	});

	async function ansehen(z: Fassungszeile) {
		const a = await leitung.fassung(z.id);
		if (a.art !== 'da') return gescheitert(a);
		inhalt = a.inhalt;
		gewaehlt = z;
	}

	async function benennen(name: string) {
		if (!gewaehlt || name.trim() === (gewaehlt.name ?? '')) return;
		const z = gewaehlt;
		const a = await leitung.benennen(z.id, name);
		if (a.art !== 'da') return gescheitert(a);
		z.name = name.trim() || null;
		liste = liste?.map((x) => (x.id === z.id ? { ...x, name: z.name } : x)) ?? null;
	}

	async function zurueckholen() {
		if (!gewaehlt || holt) return;
		holt = true;
		try {
			// Auch die Fotos: Das Zurückholen ersetzt den Stand, zu dem sie gehören.
			if (!(await editor.alles_oben())) return hinweis_zeigen({ text: 'Erst muss gesichert sein, was jetzt dasteht. Das ging gerade nicht.' });
			const a = await leitung.zurueckholen(gewaehlt.id, editor.version);
			if (a.art === 'veraltet') {
				await editor.holen();
				hinweis_zeigen({ text: 'Das Rezept hat sich gerade geändert. Bitte noch einmal.' });
			} else if (a.art === 'gesichert') {
				editor.ersetzen(a.stand);
				onschliessen();
				hinweis_zeigen({ text: 'Die Fassung gilt wieder.', rueckgaengig: editor.fassung_zuruecknehmen });
			} else gescheitert(a);
		} finally {
			holt = false;
		}
	}

	const format = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
	const wann = (z: Fassungszeile) => format.format(new Date(z.angelegtAm));
	const ANLASS: Record<string, string> = { gekocht: 'gekocht', aufnahme: 'aufgenommen', zurueckgeholt: 'zurückgeholt' };
	const unten = (z: Fassungszeile) => [z.name ? wann(z) : null, z.von, ANLASS[z.anlass]].filter(Boolean).join(', ');

	const vergleich = $derived(inhalt ? schritte_vergleichen(editor.dok, inhalt) : []);
	const lose = $derived(inhalt ? zutaten_vergleichen(editor.dok.zutaten, inhalt.zutaten).filter((z) => z.heute !== z.damals) : []);
	const kopf = $derived<Angabe[]>(inhalt ? kopf_vergleichen(editor.dok, inhalt) : []);
</script>

{#snippet worte(teile: Wortteil[])}
	{#each teile as t, i (i)}{#if i > 0}{' '}{/if}{#if t.art === 'weg'}<del>{t.text}</del>{:else if t.art === 'dazu'}<ins>{t.text}</ins>{:else}{t.text}{/if}{/each}
{/snippet}
{#snippet angaben(zeilen: Angabe[])}
	{#each zeilen as z, i (i)}
		<p class="angabe">
			<span>{z.name}</span>
			<span class="ed-wert">{#if z.heute !== null}<del>{z.heute}</del>{/if}{' '}{#if z.damals !== null}<ins>{z.damals}</ins>{/if}</span>
		</p>
	{/each}
{/snippet}

<Formblatt {offen} titel={gewaehlt ? (gewaehlt.name ?? wann(gewaehlt)) : 'Fassungen'} {onschliessen}>
	{#snippet links()}
		{#if gewaehlt}
			<button type="button" class="kopfknopf" onclick={() => (gewaehlt = null)}><Symbol name="winkel-links" groesse="1em" />&nbsp;Alle</button>
		{:else}
			<button type="button" class="kopfknopf" onclick={onschliessen}>Schließen</button>
		{/if}
	{/snippet}
	{#snippet rechts()}
		{#if gewaehlt}<button type="button" class="kopfknopf fett" disabled={holt} onclick={zurueckholen}>Zurückholen</button>{/if}
	{/snippet}

	{#if gewaehlt && inhalt}
		<label class="ed-zeile name">
			<span>Name</span>
			<input value={gewaehlt.name ?? ''} placeholder="Weniger Salz" maxlength="120" autocomplete="off" enterkeyhint="done"
				onblur={(e) => benennen(e.currentTarget.value)} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} />
		</label>
		{#if inhalt.titel !== editor.dok.titel}<p class="titel">{@render worte(worte_vergleichen(editor.dok.titel, inhalt.titel))}</p>{/if}
		{#if (inhalt.beschreibung ?? '') !== (editor.dok.beschreibung ?? '')}<p class="beschreibung">{@render worte(worte_vergleichen(editor.dok.beschreibung ?? '', inhalt.beschreibung ?? ''))}</p>{/if}
		{@render angaben([...kopf, ...lose])}
		<ol>
			{#each vergleich as v (v.id)}
				<li class={v.art}>
					<p class="satz">
						{#if v.art === 'weg'}<span class="nur-vorlesen">Käme weg: </span>{:else if v.art === 'dazu'}<span class="nur-vorlesen">Käme dazu: </span>{/if}
						{@render worte(v.text)}{#if v.unterrezept}{titel_von(v.unterrezept)}{/if}
					</p>
					{@render angaben(v.angaben)}
				</li>
			{/each}
		</ol>
	{:else if liste?.length === 0}
		<p class="leer">Noch keine. Sobald du später weiterschreibst, liegt der jetzige Stand hier.</p>
	{:else if liste}
		<ul class="ed-zeilen">
			{#each liste as z (z.id)}
				<li>
					<button type="button" class="ed-zeile" onclick={() => ansehen(z)}>
						<span>{z.name ?? wann(z)}{#if unten(z)}<span class="ed-klein">{unten(z)}</span>{/if}</span>
						<span class="winkel"><Symbol name="winkel-rechts" groesse="1.1em" /></span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</Formblatt>

<style>
	.ed-zeilen li:first-child .ed-zeile,
	.name {
		border-top: none;
	}

	.winkel {
		display: flex;
		color: var(--text-dritt);
	}

	.titel {
		padding: var(--raum-3) 0;
		font-size: 1.6rem;
		font-weight: 700;
	}

	.beschreibung {
		padding-bottom: var(--raum-3);
		font-size: 1.06rem;
		line-height: 1.4;
		overflow-wrap: anywhere;
	}

	ol {
		margin: 0;
		padding: 0;
		list-style: none;
	}

	ol li {
		padding: var(--raum-4) 0;
		border-top: 0.5px solid var(--linie-stark);
	}

	.satz {
		font-size: 1.2rem;
		line-height: 1.4;
	}

	.gleich {
		color: var(--text-zweit);
	}

	.angabe {
		display: flex;
		justify-content: space-between;
		gap: var(--raum-4);
		padding-top: var(--raum-2);
		font-size: 1.06rem;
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

	.leer {
		padding: var(--raum-5) 0;
		font-size: 1.12rem;
		color: var(--text-zweit);
	}
</style>
