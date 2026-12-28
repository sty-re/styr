<script lang="ts">
	/**
	 * Alle bekannten Codes (2026-12-06). Oben die ohne Vorrat – dort
	 * stehen die falsch angelegten, weil auf sie nie etwas gebucht wurde.
	 * Ein Tipp öffnet das Blatt mit `CodeBearbeiten`, wie im Blatt
	 * „Vorrat ändern“.
	 */
	import Seite from '#lib/components/Seite.svelte';
	import Seitenkopf from '#lib/components/Seitenkopf.svelte';
	import ZurueckLeiste from '#lib/components/ZurueckLeiste.svelte';
	import Blatt from '#lib/components/Blatt.svelte';
	import CodeBearbeiten from '#lib/components/CodeBearbeiten.svelte';
	import ProduktFoto from '#lib/components/ProduktFoto.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import Umbenennen from '#lib/components/Umbenennen.svelte';
	import { falten } from '#lib/eingabe';
	import { zuletzt } from '#lib/zuletzt.svelte';
	import { menge_zeigen } from '#lib/menge';
	import { pfad } from '#lib/pfad';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	type Code = PageData['codes'][number];
	let suche = $state('');
	let offen = $state<string | null>(null);
	const code_offen = $derived(data.codes.find((c) => c.id === offen) ?? null);
	/** Fürs Blatt: bleibt stehen, bis es hinausgefahren ist. */
	const gezeigt = zuletzt(() => code_offen);

	const passt = (c: Code) => {
		const s = falten(suche.trim());
		if (!s) return true;
		return [c.name, c.bezeichnung ?? '', c.marke ?? '', c.code.replace(/\s/g, '')].some((t) => falten(t).includes(s));
	};
	const gefiltert = $derived(data.codes.filter(passt));
	const ohne_vorrat = $derived(gefiltert.filter((c) => !c.imVorrat));

	let umbenennen = $state<{ id: string; name: string } | null>(null);
</script>

<svelte:head><title>Codes – Styr</title></svelte:head>

{#snippet codeliste(codes: Code[])}
	<div class="karte">
		{#each codes as c (c.id)}
			<button type="button" class="zeile knopfzeile" onclick={() => (offen = c.id)}>
				<ProduktFoto produktId={c.id} foto={c.foto} groesse={36} />
				<span class="spalte">
					<span>{c.name}</span>
					<span class="klein">{c.haus ? `Hauscode ${c.code}` : [c.bezeichnung, c.marke].filter(Boolean).join(' · ') || c.code}</span>
				</span>
				<Symbol name="winkel-rechts" groesse="0.85em" />
			</button>
		{/each}
	</div>
{/snippet}

<Seite>
	<ZurueckLeiste zurueck={{ text: 'Vorrat', href: '/vorrat' }} />
	<Seitenkopf titel="Codes" />

	<label class="suche">
		<Symbol name="suche" groesse="1.15em" />
		<span class="nur-vorlesen">Codes durchsuchen</span>
		<input type="search" placeholder="Suchen" bind:value={suche} autocomplete="off" enterkeyhint="search" />
	</label>

	<section>
		<div class="karte">
			<a class="zeile knopfzeile" href={pfad('/vorrat/codes/hauscodes')}>
				<span class="spalte">Hauscodes drucken</span>
				<Symbol name="winkel-rechts" groesse="0.85em" />
			</a>
		</div>
		<p class="fussnote">Eigene Codes für Ware ohne Strichcode.</p>
	</section>

	{#if ohne_vorrat.length > 0}
		<section>
			<h2>Ohne Vorrat <span class="anzahl">{ohne_vorrat.length}</span></h2>
			{@render codeliste(ohne_vorrat)}
			<p class="fussnote">Hier landen falsch angelegte Codes, weil auf sie nichts gebucht ist.</p>
		</section>
	{/if}
	<section>
		<h2>Alle <span class="anzahl">{gefiltert.length}</span></h2>
		{#if gefiltert.length > 0}
			{@render codeliste(gefiltert)}
		{:else}
			<p class="fussnote">{suche.trim() ? 'Nichts gefunden.' : 'Noch kein Code zugeordnet. Scannen geht auf der Vorratsseite.'}</p>
		{/if}
	</section>
</Seite>

<Blatt offen={code_offen !== null} titel={gezeigt.wert?.name ?? ''} klein onschliessen={() => (offen = null)} onweg={gezeigt.leeren}>
	{#snippet rechts()}
		<button type="button" class="kopfknopf fett" onclick={() => (offen = null)}>Fertig</button>
	{/snippet}
	{#if gezeigt.wert}
		{@const c = gezeigt.wert}
		<p class="blatt-fussnote kopf">
			<strong>{c.bezeichnung ?? 'Ohne Namen'}</strong>{#if c.marke}{` · ${c.marke}`}{/if}<br />
			Code {c.code} · {menge_zeigen(c.menge, c.einheit)} je Scan
		</p>
		<div class="blatt-karte">
			<button
				type="button"
				class="blatt-zeile blatt-knopfzeile"
				onclick={() => c.lebensmittelId && (umbenennen = { id: c.lebensmittelId, name: c.name })}
			>
				<span>Lebensmittel</span>
				<span class="wert">{c.name}<Symbol name="winkel-rechts" groesse="0.85em" /></span>
			</button>
		</div>
		<p class="blatt-fussnote">Umbenennen gilt überall. Gehört der Code zu etwas anderem, unten bei „Gehört zu“ eintragen.</p>
		<div class="blatt-karte">
			{#key c.id}
				<CodeBearbeiten {c} platzhalter={c.name} liste="codes-bekannte" onfertig={() => (offen = null)} />
			{/key}
		</div>
	{/if}
</Blatt>

<Umbenennen lebensmittel={umbenennen} onfertig={() => (umbenennen = null)} onschliessen={() => (umbenennen = null)} />

<datalist id="codes-bekannte">
	{#each data.bekannte as n (n)}<option value={n}></option>{/each}
</datalist>

<style>
	/* Suche wie im Vorrat und bei den Rezepten */
	.suche {
		display: flex;
		align-items: center;
		gap: var(--raum-2);
		padding: 0 var(--raum-4);
		margin-bottom: var(--raum-5);
		min-height: var(--treffflaeche);
		border-radius: var(--radius-rund);
		background: var(--ruhend);
		color: var(--text-zweit);
	}
	.suche input {
		flex: 1;
		min-width: 0;
		min-height: var(--treffflaeche);
		border: none;
		background: none;
		outline: none;
		color: var(--text);
		font-size: var(--koerper);
		-webkit-appearance: none;
		appearance: none;
	}
	.suche input::placeholder {
		color: var(--text-zweit);
	}
	section {
		margin-bottom: var(--raum-5);
	}
	h2 {
		font-size: var(--kopfzeile);
		font-weight: 600;
		line-height: 1.3;
		color: var(--text);
		padding: 2px var(--raum-4) var(--raum-2);
		margin: 0;
	}
	.karte {
		background: var(--flaeche);
		border-radius: var(--radius);
		overflow: hidden;
	}
	.zeile {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		min-height: var(--zeile);
		/* Zwei Zeilen Text werden damit 60 px hoch. */
		padding: 9px var(--raum-4);
		font-size: var(--koerper);
		color: var(--text);
	}
	.knopfzeile {
		width: 100%;
		background: none;
		border: none;
		font: inherit;
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}
	.knopfzeile:active {
		background: var(--flaeche-gedrueckt);
	}
	/* Die Linie beginnt beim Namen, nicht unter dem Foto. */
	.zeile:has(> :global(.foto-rahmen)) {
		--trenner-links: calc(var(--raum-4) + 36px + var(--raum-3));
	}
	.anzahl {
		font-size: var(--unterzeile);
		font-weight: 400;
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}
	.knopfzeile > :global(svg) {
		color: var(--text-dritt);
		flex: 0 0 auto;
	}
	.spalte {
		flex: 1;
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.klein {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}
	.fussnote {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: var(--raum-2) var(--raum-4) 0;
		margin: 0;
	}
	.kopf {
		margin-bottom: var(--raum-3);
	}
	.wert {
		display: inline-flex;
		align-items: center;
		gap: var(--raum-2);
		color: var(--text-zweit);
	}
</style>
