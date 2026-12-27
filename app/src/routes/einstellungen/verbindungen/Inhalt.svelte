<script lang="ts">
	import { enhance } from '$app/forms';
	import Aktionsblatt from '#lib/components/Aktionsblatt.svelte';
	import Schalter from '#lib/components/Schalter.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { einstellungs_aktion, rahmen_holen } from '#lib/einstellungen';
	import { nach_safari } from '#lib/nach_safari';
	import { pfad } from '#lib/pfad';
	import type { PageData } from './$types';

	/**
	 * Verbindungen: Pleje mit Adresse und Schlüssel, Home Assistant mit dem
	 * Weg dorthin. Bei Pleje genügt es, auf einer Seite zu verbinden, die
	 * andere bekommt es mit (lib/server/verbund.ts). Kvit steht erst da, wenn
	 * es sich gemeldet hat (lib/server/kvit.ts): Eingerichtet wird es dort.
	 */
	type Antwort = { fehler?: string; url?: string; verbunden?: boolean; grund?: string | null } | null;
	let { data, form }: { data: PageData; form: Antwort } = $props();

	const aktion = einstellungs_aktion('die Verbindung', () => (prueft = false));
	const p = $derived(data.pleje);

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

	const kurz = (url: string) => url.replace(/^https?:\/\//, '');

	/** Im Einstellungsblatt geht das Untermenü dort auf, statt die Seite zu wechseln. */
	const rahmen = rahmen_holen();
	function zu_den_schluesseln(e: MouseEvent) {
		if (!rahmen || e.metaKey || e.ctrlKey || e.shiftKey) return;
		e.preventDefault();
		rahmen.oeffnen('/einstellungen/kurzbefehle');
	}
</script>

<section>
	<h2>Pleje</h2>
	{#if p.stand === 'aus'}
		<form
			method="POST"
			action={pfad('/einstellungen/verbindungen?/verbinden')}
			use:enhance={(e) => {
				prueft = true;
				const danach = aktion(e);
				return async (r) => {
					if (typeof danach === 'function') await danach(r);
					prueft = false;
				};
			}}
		>
			<div class="karte">
				<label class="zeile">
					<span>Server</span>
					<input
						type="url"
						name="url"
						inputmode="url"
						value={form?.url ?? ''}
						placeholder="https://pleje.example.net"
						autocapitalize="none"
						autocomplete="off"
						spellcheck="false"
						required
					/>
				</label>
				<label class="zeile">
					<span>Schlüssel</span>
					<input type="password" name="schluessel" placeholder="pleje_…" autocomplete="off" required />
				</label>
				<button class="zeile akzent knopfzeile" disabled={prueft}>{prueft ? 'Prüft …' : 'Verbinden'}</button>
			</div>
		</form>
		{#if form?.fehler}
			<p class="fussnote fehler" role="alert">{form.fehler}</p>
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
				<span class="wert" class:rot={p.stand === 'fehler'}>{p.stand === 'fehler' ? 'gestört' : 'verbunden'}</span>
			</div>
			{#if p.stand === 'verbunden' && p.link}
				<a class="zeile akzent" href={p.link} target="_blank" rel="noopener noreferrer external" onclick={nach_safari}>Pleje öffnen</a>
			{/if}
			<button type="button" class="zeile rot knopfzeile" onclick={() => (frage = true)}>Verbindung trennen</button>
		</div>
		{#if p.stand === 'fehler'}
			<p class="fussnote fehler" role="alert">{p.fehler}</p>
		{/if}
		<p class="fussnote">
			{p.gegenseitig
				? 'Beide kennen sich: Styr zeigt auf „Heute“, was zu pflegen ist. Pleje kennt den Vorrat an Batterien und setzt fehlende auf die Einkaufsliste.'
				: `Styr zeigt auf „Heute“, was zu pflegen ist. Pleje kennt Styr noch nicht${form?.grund ? `: ${form.grund}` : '. Trennen und neu verbinden holt das nach.'}`}
		</p>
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

{#if data.kvit}
	<section>
		<h2>Kvit</h2>
		<div class="karte">
			<div class="zeile">
				<span class="spalte">{kurz(data.kvit.url)}</span>
				<span class="wert">verbunden</span>
			</div>
			<a class="zeile akzent" href={data.kvit.url} target="_blank" rel="noopener noreferrer external" onclick={nach_safari}>Kvit öffnen</a>
			<button type="button" class="zeile rot knopfzeile" onclick={() => (frage_kvit = true)}>Verbindung trennen</button>
		</div>
		<p class="fussnote">Kvit liest Kassenbons und räumt sie in den Vorrat ein. Ob es vorher fragt, steht dort in den Einstellungen.</p>
		<form method="POST" action={pfad('/einstellungen/verbindungen?/kvit_trennen')} use:enhance={aktion} bind:this={form_kvit} hidden></form>
	</section>
{/if}

<section>
	<h2>Home Assistant</h2>
	<div class="karte">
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
		Die Integration bringt Einkaufsliste, Essensplan und Vorrat nach Home Assistant. Sie braucht einen Schlüssel mit dem
		Bereich „Haushalt (API v1)“. Läuft Styr als App in Home Assistant, richtet sich das von selbst ein.
	</p>
</section>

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
		font-size: var(--fussnote);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-zweit);
		padding: 0 var(--raum-4) var(--raum-2);
	}

	.karte {
		background: var(--flaeche);
		border-radius: var(--radius-gross);
		border: 0.5px solid var(--linie);
		overflow: hidden;
	}

	.kachel {
		margin-top: var(--raum-4);
	}

	.zeile {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-4);
		min-height: var(--treffflaeche);
		padding: var(--raum-2) var(--raum-4);
		font-size: var(--koerper);
		color: var(--text);
		text-decoration: none;
	}

	.zeile + .zeile {
		border-top: 0.5px solid var(--linie);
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
		border-width: 0;
		border-style: solid;
		border-color: var(--linie);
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
		color: var(--signal-leer);
	}

	.fussnote {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: var(--raum-2) var(--raum-4) 0;
	}

	.fussnote.fehler {
		color: var(--signal-leer);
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
