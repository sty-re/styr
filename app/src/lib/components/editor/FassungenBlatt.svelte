<script lang="ts">
	/**
	 * Frühere Stände: ansehen, was sich unterscheidet, benennen,
	 * zurückholen. Beim Zurückholen wird der jetzige Stand selbst eine
	 * Fassung, es geht also nichts verloren.
	 */
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { am_netz, keine_verbindung } from '#lib/netz';
	import { pfad } from '#lib/pfad';
	import type { Rezeptdokument } from '#lib/rezept_dokument';
	import type { RezeptEditor, Stand } from '#lib/rezept_editor.svelte';
	import { schritte_vergleichen, zutaten_vergleichen, worte_vergleichen, type Angabe, type Wortteil } from '#lib/rezept_unterschied';
	import Blatt from '../Blatt.svelte';
	import Symbol from '../Symbol.svelte';

	let {
		editor,
		rezeptId,
		offen,
		titel_von,
		onschliessen
	}: { editor: RezeptEditor; rezeptId: string; offen: boolean; titel_von: (id: string) => string; onschliessen: () => void } = $props();

	type Zeile = { id: string; nr: number; name: string | null; anlass: string; angelegtAm: string; von: string | null };
	let liste = $state<Zeile[] | null>(null);
	let gewaehlt = $state<Zeile | null>(null);
	let inhalt = $state<Rezeptdokument | null>(null);
	let holt = $state(false);

	const adresse = $derived(pfad(`/rezepte/${rezeptId}/fassungen`));

	/** Holt oder schickt etwas. null: ging nicht, steht dann schon unten. */
	async function fragen(weg: string, init?: RequestInit): Promise<Response | null> {
		try {
			const a = await fetch(`${adresse}${weg}`, init);
			if (a.ok || a.status === 409) return a;
			hinweis_zeigen({ text: 'Das hat nicht geklappt.' });
		} catch (f) {
			if (am_netz(f)) keine_verbindung();
			else hinweis_zeigen({ text: 'Das hat nicht geklappt.' });
		}
		return null;
	}
	const json = (method: string, koerper: object): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(koerper) });

	$effect(() => {
		if (!offen) return;
		gewaehlt = null;
		inhalt = null;
		// Erst sichern: Sonst fehlte der Stand, den diese Bearbeitung ablöst.
		void editor.sichern().then(async () => {
			const a = await fragen('');
			if (a) liste = await a.json();
			else onschliessen();
		});
	});

	async function ansehen(z: Zeile) {
		const a = await fragen(`/${z.id}`);
		if (!a) return;
		inhalt = await a.json();
		gewaehlt = z;
	}

	async function benennen(name: string) {
		if (!gewaehlt || name.trim() === (gewaehlt.name ?? '')) return;
		const z = gewaehlt;
		if (await fragen(`/${z.id}`, json('PATCH', { name }))) {
			z.name = name.trim() || null;
			liste = liste?.map((x) => (x.id === z.id ? { ...x, name: z.name } : x)) ?? null;
		}
	}

	async function zurueckholen() {
		if (!gewaehlt || holt) return;
		holt = true;
		try {
			// Auch die Fotos: Das Zurückholen ersetzt den Stand, zu dem sie gehören.
			if (!(await editor.alles_oben())) return keine_verbindung();
			const a = await fragen(`/${gewaehlt.id}`, json('POST', { version: editor.version }));
			if (!a) return;
			const stand = (await a.json()) as Stand;
			if (a.status === 409) {
				await editor.holen();
				hinweis_zeigen({ text: 'Das Rezept hat sich gerade geändert. Bitte noch einmal.' });
				return;
			}
			editor.ersetzen(stand);
			onschliessen();
			hinweis_zeigen({ text: 'Die Fassung gilt wieder.', rueckgaengig: editor.rueckgaengig });
		} finally {
			holt = false;
		}
	}

	const format = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
	const wann = (z: Zeile) => format.format(new Date(z.angelegtAm));
	const ANLASS: Record<string, string> = { gekocht: 'gekocht', aufnahme: 'aufgenommen', zurueckgeholt: 'zurückgeholt' };
	const unten = (z: Zeile) => [z.name ? wann(z) : null, z.von, ANLASS[z.anlass]].filter(Boolean).join(', ');

	const vergleich = $derived(inhalt ? schritte_vergleichen(editor.dok, inhalt) : []);
	const lose = $derived(inhalt ? zutaten_vergleichen(editor.dok.zutaten, inhalt.zutaten).filter((z) => z.heute !== z.damals) : []);
	const portionen = $derived<Angabe[]>(
		inhalt && inhalt.portionen !== editor.dok.portionen
			? [{ name: 'Portionen', heute: String(editor.dok.portionen), damals: String(inhalt.portionen) }]
			: []
	);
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

<Blatt {offen} titel={gewaehlt ? (gewaehlt.name ?? wann(gewaehlt)) : 'Fassungen'} {onschliessen}>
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
		{@render angaben([...portionen, ...lose])}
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
</Blatt>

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
