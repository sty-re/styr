<script lang="ts">
	import { onMount, tick } from 'svelte';
	import { enhance } from '$app/forms';
	import Aktionsblatt from '#lib/components/Aktionsblatt.svelte';
	import Anklopfen from '#lib/components/Anklopfen.svelte';
	import Schalter from '#lib/components/Schalter.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { einstellungs_aktion, neu_laden_holen, rahmen_holen } from '#lib/einstellungen';
	import { ERLAUBT } from '#lib/klopfen';
	import { nach_safari } from '#lib/nach_safari';
	import { NAMEN } from '#lib/nachbar';
	import { HA_PANEL_HINWEIS, ist_ha_panel } from '#lib/verbund';
	import { pfad } from '#lib/pfad';
	import type { Gefunden } from '#lib/server/klopfen';
	import type { PageData } from './$types';

	/**
	 * Verbindungen: Pleje mit Adresse und Schlüssel, Home Assistant mit dem
	 * Weg dorthin. Bei Pleje genügt es, auf einer Seite zu verbinden, die
	 * andere bekommt es mit (lib/server/verbund.ts). Steht Pleje nebenan,
	 * klopft Styr an, und niemand muss etwas kopieren (lib/server/klopfen.ts).
	 * Kvit kann auf beiden Seiten anklopfen. Von Hand verbindet man es in Kvit.
	 */
	type Antwort = { fehler?: string; url?: string; verbunden?: boolean; grund?: string | null } | null;
	let { data, form }: { data: PageData; form: Antwort } = $props();

	const aktion = einstellungs_aktion('die Verbindung', () => (prueft = false));
	const p = $derived(data.pleje);
	let panel_hinweis = $state(false);
	const verbinden: typeof aktion = (e) => {
		// Ingress-Links gehören zur HA-Sitzung. Schon hier abfangen, bevor das Formular hinausgeht.
		if (feld_adresse && ist_ha_panel(feld_adresse.value)) {
			e.cancel();
			panel_hinweis = true;
			feld_adresse.value = '';
			feld_adresse.focus();
			return;
		}
		panel_hinweis = false;
		prueft = true;
		const danach = aktion(e);
		return async (r) => {
			try {
				if (typeof danach === 'function') await danach(r);
			} finally {
				prueft = false;
			}
		};
	};

	let prueft = $state(false);
	let frage = $state(false);
	let form_trennen: HTMLFormElement | undefined = $state();
	let frage_kvit = $state(false);
	let form_kvit: HTMLFormElement | undefined = $state();

	/* Je Person. Scheitert das Speichern, springt der Schalter zurück. */
	let form_kachel: HTMLFormElement | undefined = $state();
	let schalter_neu = $state(0);
	const aktion_kachel = einstellungs_aktion('der Schalter', () => schalter_neu++);
	function kachel_geschaltet(e: Event) {
		if (!form_kachel) return;
		(form_kachel.elements.namedItem('an') as HTMLInputElement).value = (e.target as HTMLInputElement).checked ? 'an' : 'aus';
		form_kachel.requestSubmit();
	}

	/** Wer unter einer Nachbaradresse antwortet. Kommt nach: Die Seite wartet nicht darauf. */
	let gefunden = $state<Gefunden[]>([]);
	/** Doch mit Adresse und Schlüssel: bei einer älteren Fassung oder wenn Pleje woanders steht. */
	let von_hand = $state<{ adresse: string } | null>(null);
	/** Wer schon tippt, behält das Formular, auch wenn Pleje inzwischen antwortet. */
	let tippt = $state(false);
	$effect(() => {
		if (p.stand !== 'aus') [tippt, von_hand] = [false, null];
	});
	/** Kvit nur, wenn es aufmacht: Von Hand wird es dort eingerichtet, nicht hier. */
	const nebenan = $derived(gefunden.filter((n) => (n.app === 'kvit' ? !data.kvit && n.klopfen : p.stand === 'aus' && !von_hand && !tippt && !form?.fehler)));
	const pleje_nebenan = $derived(nebenan.find((n) => n.app === 'pleje'));
	let klopft_an = $state<Gefunden | null>(null);
	const neu_laden = neu_laden_holen();
	let blick = 0;
	async function umsehen() {
		const dieser = ++blick;
		const r = await fetch(pfad('/einstellungen/verbindungen/klopfen')).catch(() => null);
		if (!r?.ok) return;
		const d = (await r.json()) as { gefunden: Gefunden[]; verbunden: string[] };
		// Verbunden oder getrennt hat inzwischen jemand woanders: Dann stimmt auch `data` nicht mehr.
		const da = new Set(d.verbunden);
		if (da.has('pleje') !== (p.stand !== 'aus') || da.has('kvit') !== !!data.kvit) await neu_laden();
		if (dieser === blick) gefunden = d.gefunden;
	}
	/* Beim Öffnen, und noch einmal, wenn eine Verbindung kam oder ging: Wer eben getrennt hat, findet die App gleich unter „Gefunden“. */
	const wer_da_ist = $derived(`${p.stand} ${data.kvit?.url}`);
	$effect(() => {
		void wer_da_ist;
		void umsehen();
	});
	/* Und beim Wiederkommen, auch aus dem Fenster daneben: Vielleicht hat drüben jemand etwas geändert. */
	onMount(() => {
		const wieder_da = () => void (document.visibilityState === 'visible' && umsehen());
		document.addEventListener('visibilitychange', wieder_da);
		window.addEventListener('focus', wieder_da);
		return () => {
			document.removeEventListener('visibilitychange', wieder_da);
			window.removeEventListener('focus', wieder_da);
		};
	});
	let feld_adresse: HTMLInputElement | undefined = $state();
	let feld_schluessel: HTMLInputElement | undefined = $state();
	async function selbst_eintragen(adresse: string) {
		von_hand = { adresse };
		await tick();
		(adresse ? feld_schluessel : feld_adresse)?.focus();
	}

	const kurz = (url: string) => url.replace(/^https?:\/\//, '');

	/** Im Einstellungsblatt geht das Untermenü dort auf, statt die Seite zu wechseln. */
	const rahmen = rahmen_holen();
	// Als Seite lädt Klopft.svelte sie mit, das Blatt hat seine eigenen Daten.
	onMount(() => {
		if (!rahmen) return;
		const neu = () => void rahmen.neu_laden();
		window.addEventListener(ERLAUBT, neu);
		return () => window.removeEventListener(ERLAUBT, neu);
	});
	function zu_den_schluesseln(e: MouseEvent) {
		if (!rahmen || e.metaKey || e.ctrlKey || e.shiftKey) return;
		e.preventDefault();
		rahmen.oeffnen('/einstellungen/kurzbefehle');
	}
</script>

{#if nebenan.length}
	<section>
		<h2>Gefunden</h2>
		<div class="karte">
			{#each nebenan as n (n.app)}
				<div class="zeile fund">
					<img src={pfad(`/apps/${n.app}.svg`)} alt="" width="40" height="40" />
					<span class="spalte">
						<span>{NAMEN[n.app]}</span>
						<span class="klein adresse">{kurz(n.url)}</span>
					</span>
					<button type="button" class="verbinden" aria-label="{NAMEN[n.app]} verbinden" onclick={() => (n.klopfen ? (klopft_an = n) : void selbst_eintragen(n.url))}>Verbinden</button>
				</div>
			{/each}
			{#if pleje_nebenan}
				<button type="button" class="zeile knopfzeile" onclick={() => void selbst_eintragen('')}>
					<span>Andere Adresse …</span>
					<span class="wert"><Symbol name="winkel-rechts" groesse="0.95em" /></span>
				</button>
			{/if}
		</div>
		<p class="fussnote">
			{#if nebenan.length > 1}
				Unter den Nachbar&shy;adressen gefunden. Verbunden sind sie erst, wenn du es dort erlaubst.
			{:else if pleje_nebenan}
				Unter der Nachbar&shy;adresse gefunden. Verbunden ist es erst, wenn du es dort erlaubst. Danach zeigt Styr auf „Heute“, was zu
				pflegen ist, und Pleje kennt den Vorrat an Batterien und setzt fehlende auf die Einkaufsliste.
			{:else}
				Öffne Kvit mit einem Paperless-Konto mit Superuser-Rechten. Vergleiche die Zahl und tippe in Kvit auf „Erlauben“, wenn sie übereinstimmt.
			{/if}
		</p>
	</section>
{/if}

{#if !pleje_nebenan}
<section>
	<h2>Pleje</h2>
	{#if p.stand === 'aus'}
		<form
			method="POST"
			action={pfad('/einstellungen/verbindungen?/verbinden')}
			oninput={(e) => (tippt = [...new FormData(e.currentTarget).values()].some(Boolean))}
			use:enhance={verbinden}
		>
			<div class="karte">
				<label class="zeile">
					<span>Server</span>
					<input
						type="url"
						name="url"
						inputmode="url"
						value={form?.url ?? von_hand?.adresse ?? ''}
						bind:this={feld_adresse}
						oninput={() => (panel_hinweis = false)}
						placeholder="https://pleje.example.net"
						autocapitalize="none"
						autocomplete="off"
						spellcheck="false"
						required
					/>
				</label>
				<label class="zeile">
					<span>Schlüssel</span>
					<input type="password" name="schluessel" placeholder="pleje_…" autocomplete="off" required bind:this={feld_schluessel} />
				</label>
				<button class="zeile akzent knopfzeile" disabled={prueft}>{prueft ? 'Prüft …' : 'Verbinden'}</button>
			</div>
		</form>
		{#if panel_hinweis || form?.fehler}
			<p class="fussnote fehler" role="alert">{panel_hinweis ? HA_PANEL_HINWEIS : form?.fehler}</p>
		{:else if form?.grund}
			<p class="fussnote" role="status">{form.grund}</p>
		{/if}
		<p class="fussnote">
			Pleje weiß, was an Haus und Geräten wann zu pflegen ist. Verbunden zeigt Styr auf „Heute“, was dran ist, und Pleje
			kennt den Vorrat an Batterien und setzt fehlende auf die Einkaufsliste.
		</p>
		<ol class="anleitung">
			<li>In Pleje auf das Profilbild tippen, dann unter <strong>Verbindungen</strong> auf <strong>Schlüssel</strong>.</li>
			<li>Als Name „Styr“ eintragen, bei „Darf“ <strong>alles</strong>, dann <strong>Anlegen</strong>.</li>
			<li>Schlüssel und Adresse kopieren und oben einsetzen. Pleje zeigt den Schlüssel nur einmal.</li>
		</ol>
		<p class="fussnote">Einmal genügt: Wer schon in Pleje Styr eingetragen hat, muss hier nichts tun.</p>
	{:else}
		<div class="karte">
			<div class="zeile">
				<span class="spalte">
					<span>{kurz(p.url)}</span>
					{#if p.stand === 'verbunden' && p.version}<span class="klein">Pleje {p.version}</span>{/if}
				</span>
				<span class="wert" class:rot={p.stand === 'fehler'}>{p.stand === 'fehler' ? 'gestört' : p.gegenseitig ? 'verbunden' : 'einseitig'}</span>
			</div>
			{#if p.stand === 'verbunden' && p.link}
				<a class="zeile akzent" href={p.link} target="_blank" rel="noopener noreferrer external" onclick={nach_safari}>Pleje öffnen</a>
			{/if}
			<button type="button" class="zeile rot knopfzeile" onclick={() => (frage = true)}>Verbindung trennen</button>
		</div>
		{#if p.stand === 'fehler' || !p.gegenseitig}
			{#if p.stand === 'verbunden'}
				<p class="fussnote">Pleje kennt Styr nicht oder erreicht es nicht mehr. Prüfe, ob Pleje die Serveradresse von Styr erreicht, und verbinde dann erneut. Bei einer Home-Assistant-App braucht Docker dafür einen freigegebenen Port und eine direkte Adresse.</p>
			{/if}
			{#if form?.fehler || form?.grund || p.stand === 'fehler'}
				<p class="fussnote fehler" role="alert">{form?.fehler ?? form?.grund ?? (p.stand === 'fehler' ? p.fehler : '')}</p>
			{/if}
			<form method="POST" action={pfad('/einstellungen/verbindungen?/verbinden')} use:enhance={verbinden} class="karte noch-einmal">
				{#if p.stand === 'fehler'}
					<!-- Pleje ist umgezogen: Mit der alten Adresse hülfe auch ein neuer Schlüssel nicht. -->
					<label class="zeile">
						<span>Server</span>
						<input type="url" name="url" inputmode="url" value={form?.url ?? p.url} autocapitalize="none" autocomplete="off" spellcheck="false" required />
					</label>
				{:else}
					<input type="hidden" name="url" value={p.url} />
				{/if}
				<label class="zeile">
					<span>Neuer Schlüssel</span>
					<input type="password" name="schluessel" placeholder="Optional" autocomplete="off" />
				</label>
				<button class="zeile akzent knopfzeile" disabled={prueft}>{prueft ? 'Prüft …' : 'Erneut verbinden'}</button>
			</form>
			<p class="fussnote">Bei gleicher Adresse genügt der bisherige Schlüssel, lass das Feld dann leer. Ist er ungültig oder darf er nur lesen{p.stand === 'fehler' ? ', oder hat Pleje eine neue Adresse' : ''}, lege in Pleje einen neuen mit „Darf alles“ an.</p>
		{:else}
			<p class="fussnote">Beide kennen sich. Styr zeigt auf „Heute“, was zu pflegen ist. Pleje kennt den Vorrat an Batterien und setzt fehlende auf die Einkaufsliste.</p>
		{/if}
		<form method="POST" action={pfad('/einstellungen/verbindungen?/kachel')} use:enhance={aktion_kachel} bind:this={form_kachel} class="karte kachel">
			<input type="hidden" name="an" value={data.pflege_zeigen ? 'an' : 'aus'} />
			<div style="display: contents" onchange={kachel_geschaltet}>
				{#key schalter_neu}<Schalter text="Pflege auf „Heute“ zeigen" checked={data.pflege_zeigen} />{/key}
			</div>
		</form>
		<p class="fussnote">Gilt nur für dich, die Verbindung für alle im Haushalt.</p>
		<form method="POST" action={pfad('/einstellungen/verbindungen?/trennen')} use:enhance={aktion} bind:this={form_trennen} hidden></form>
	{/if}
</section>
{/if}

{#if data.kvit}
	<section>
		<h2>Kvit</h2>
		<div class="karte">
			<div class="zeile">
				<span class="spalte">{kurz(data.kvit.url)}</span>
				<span class="wert">verbunden</span>
			</div>
			{#if data.kvit.link}
				<a class="zeile akzent" href={data.kvit.link} target="_blank" rel="noopener noreferrer external" onclick={nach_safari}>
					{data.kvit.link.startsWith('/') ? 'Kvit in Home Assistant' : 'Kvit öffnen'}
				</a>
			{/if}
			<button type="button" class="zeile rot knopfzeile" onclick={() => (frage_kvit = true)}>Verbindung trennen</button>
		</div>
		<p class="fussnote">
			{#if !data.kvit.link}
				Öffne Kvit über seine eigene Adresse oder in Home Assistant unter Einstellungen › Apps.
			{:else if data.kvit.link.startsWith('/')}
				Für die App-Seite brauchst du Adminrechte in Home Assistant. Du kannst Kvit auch über seine eigene Adresse öffnen.
			{/if}
			Kvit liest die Artikel aus dem Text von Paperless. Dafür brauchst du keine KI.
		</p>
		<form method="POST" action={pfad('/einstellungen/verbindungen?/kvit_trennen')} use:enhance={aktion} bind:this={form_kvit} hidden></form>
	</section>
{/if}

<section>
	<h2>Home Assistant</h2>
	<div class="karte">
		{#if !data.haApp}
			<a class="zeile" href={pfad('/home-assistant')} data-sveltekit-reload>
				<span>Integration einrichten</span>
				<span class="wert"><Symbol name="winkel-rechts" groesse="0.95em" /></span>
			</a>
		{/if}
		<a class="zeile" href={pfad('/einstellungen/kurzbefehle')} onclick={zu_den_schluesseln}>
			<span>Schlüssel anlegen</span>
			<span class="wert"><Symbol name="winkel-rechts" groesse="0.95em" /></span>
		</a>
		<a class="zeile" href="https://docs.sty.re/home-assistant/" target="_blank" rel="noopener noreferrer external">
			<span>Anleitung</span>
			<span class="wert akzent">docs.sty.re</span>
		</a>
	</div>
	<p class="fussnote">
		Die Integration bringt Einkaufsliste, Essensplan und Vorrat nach Home Assistant.
		{#if data.haApp}Starte Home Assistant nach der Installation einmal neu und bestätige Styr unter „Geräte &amp; Dienste“.
		{:else}Vergleiche die Zahl in beiden Apps. Für ältere Versionen legst du einen Schlüssel mit dem Bereich „Haushalt (API v1)“ an.{/if}
	</p>
</section>

<Anklopfen bei={klopft_an} onschliessen={() => (klopft_an = null)} onverbunden={neu_laden} onvonhand={() => void selbst_eintragen(pleje_nebenan?.url ?? '')} />

<Aktionsblatt
	offen={frage}
	nachricht="Die Kachel auf „Heute“ verschwindet, und Pleje kennt den Vorrat nicht mehr. In beiden Apps bleibt sonst alles, wie es ist."
	aktionen={[
		{
			text: 'Verbindung trennen',
			zerstoerend: true,
			tun: () => {
				frage = false;
				form_trennen?.requestSubmit();
			}
		}
	]}
	onabbrechen={() => (frage = false)}
/>

<Aktionsblatt
	offen={frage_kvit}
	nachricht="Kvit kann dann keine Kassenbons mehr einräumen. Der Vorrat und was Styr zu den Bons gelernt hat, bleiben."
	aktionen={[
		{
			text: 'Verbindung trennen',
			zerstoerend: true,
			tun: () => {
				frage_kvit = false;
				form_kvit?.requestSubmit();
			}
		}
	]}
	onabbrechen={() => (frage_kvit = false)}
/>

<style>
	section {
		margin-bottom: var(--raum-5);
	}

	h2 {
		font-size: var(--kopfzeile);
		font-weight: 600;
		line-height: 1.3;
		color: var(--text-zweit);
		padding: 2px var(--raum-4) var(--raum-2);
	}

	.karte {
		background: var(--flaeche);
		border-radius: var(--radius);
		overflow: hidden;
	}

	.kachel,
	.noch-einmal {
		margin-top: var(--raum-4);
	}

	.zeile {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-4);
		min-height: var(--zeile);
		/* Zwei Zeilen Text werden damit 60 px hoch. */
		padding: 9px var(--raum-4);
		font-size: var(--koerper);
		color: var(--text);
		text-decoration: none;
	}

	.zeile:is(a, button):active {
		background: var(--flaeche-gedrueckt);
	}

	.zeile input {
		flex: 1;
		min-width: 0;
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: right;
		text-overflow: ellipsis;
	}

	.zeile input::placeholder {
		color: var(--text-zweit);
	}

	.knopfzeile {
		width: 100%;
		background: none;
		border: none;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.spalte {
		display: flex;
		flex-direction: column;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	/* Bleiben Name und Adresse keine 7,5em, rückt der Knopf darunter. */
	.fund {
		flex-wrap: wrap;
		justify-content: flex-start;
		row-gap: var(--raum-2);
		--trenner-links: calc(40px + 2 * var(--raum-4));
	}

	.fund img {
		flex: none;
		border-radius: 23%;
	}

	.fund .spalte {
		flex: 1 1 min(7.5em, 100% - 40px - var(--raum-4));
	}

	/* Eine Adresse bricht um, wo es sein muss, aber nie mit einem Trennstrich: Der sähe aus, als gehörte er dazu. */
	.adresse {
		hyphens: none;
		overflow-wrap: anywhere;
	}

	.verbinden {
		flex: none;
		margin-left: auto;
		min-height: 34px;
		padding: var(--raum-1) var(--raum-4);
		border: 0;
		border-radius: var(--radius-rund);
		background: var(--akzent-leise);
		color: var(--akzent);
		font: inherit;
		font-size: var(--unterzeile);
		font-weight: 600;
		cursor: pointer;
	}

	@media (prefers-reduced-motion: no-preference) {
		.fund {
			animation: auftauchen 0.5s cubic-bezier(0.32, 0.72, 0, 1) both;
		}
	}

	@keyframes auftauchen {
		from {
			opacity: 0;
			transform: translateY(8px);
		}
	}

	.klein {
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.wert {
		flex: none;
		color: var(--text-zweit);
	}

	.akzent,
	.wert.akzent {
		color: var(--akzent);
	}

	.rot,
	.wert.rot,
	.fehler {
		color: var(--schwere-kritisch);
	}

	.fussnote {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: var(--raum-2) var(--raum-4) 0;
	}

	.fussnote.fehler {
		color: var(--schwere-kritisch);
	}

	.anleitung {
		margin: 0;
		padding: var(--raum-3) var(--raum-4) 0 calc(var(--raum-4) + 1.2em);
		display: flex;
		flex-direction: column;
		gap: var(--raum-1);
		font-size: var(--unterzeile);
		line-height: 1.45;
	}
</style>
