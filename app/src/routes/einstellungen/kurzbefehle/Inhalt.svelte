<script lang="ts">
	import { ansagen } from '#lib/ansage';
	import { statusmeldung } from '#lib/statusmeldung';
	import { tick } from 'svelte';
	import type { SubmitFunction } from '$app/forms';
	import { enhance } from '$app/forms';
	import { einstellungs_aktion } from '#lib/einstellungen';
	import { braucht_adresse } from '#lib/ha_app';
	import { pfad } from '#lib/pfad';
	import Aktionsblatt from '#lib/components/Aktionsblatt.svelte';
	import { STANDARD, FELDER, stand } from '#lib/ha_freigaben';
	import HaFreigaben from '#lib/components/HaFreigaben.svelte';
	import Formblatt from '#lib/components/Formblatt.svelte';
	import { BEREICHE, bereich_name, type ApiBereich } from '#lib/schluesselbereiche';
	import type { ActionData, PageData } from './$types';

	/**
	 * Kurzbefehle und Sprachassistenten (2026-12-04). „Hey Siri, auf die
	 * Liste“ – „Milch und Butter“ – fertig. Dafür braucht der Kurzbefehl
	 * einen eigenen Schlüssel, denn er hat keine Anmeldung.
	 * Der Schlüssel ist nur einmal zu sehen, direkt nach dem Anlegen.
	 */
	let { data, form }: { data: PageData; form: ActionData | null } = $props();

	/* Als Seite (+page.svelte) und im Einstellungsblatt (2026-12-04). */
	const aktion = einstellungs_aktion();

	let fuer_home_assistant = $state(false);
	let wahl = $state({ ...STANDARD });
	let ziel = $state<PageData['schluessel'][number] | null>(null);
	let blatt_offen = $state(false);
	let widerrufen = $state<{ id: string; name: string } | null>(null);
	let kopiert = $state<string | null>(null);
	let von_hand = $state<string | null>(null);
	let form_anlegen: HTMLFormElement | undefined = $state();
	let form_widerrufen: HTMLFormElement | undefined = $state();
	let name_wert = $state('Kurzbefehl iPhone');
	let bereich_wert = $state<ApiBereich>('liste');
	let widerruf_id = $state('');


	const datum = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short', year: 'numeric' });
	const zuletzt = (iso: string | null) => (iso ? `zuletzt am ${datum.format(new Date(iso))}` : 'noch nie benutzt');

	async function kopieren(text: string, was: string) {
		von_hand = null;
		kopiert = null;
		try {
			await navigator.clipboard.writeText(text);
			kopiert = was;
			ansagen('Kopiert');
			setTimeout(() => { if (kopiert === was) kopiert = null; }, 2000);
		} catch {
			// Bei HTTP im Heimnetz fehlt navigator.clipboard. Den Wert dann außerhalb des Knopfs anbieten.
			von_hand = was;
		}
	}

	function blatt_oeffnen(fuer_ha = false) {
		von_hand = null;
		fuer_home_assistant = fuer_ha;
		wahl = { ...STANDARD };
		name_wert = fuer_ha ? 'Home Assistant' : 'Kurzbefehl iPhone';
		bereich_wert = fuer_ha ? 'haushalt' : 'liste';
		blatt_offen = true;
	}

	async function anlegen(e?: SubmitEvent) {
		e?.preventDefault();
		blatt_offen = false;
		// Erst nach dem Rendern der Werte absenden.
		await tick();
		form_anlegen?.requestSubmit();
	}

	/** Erst hier steht fest, was hinausgeht. Ginge das Blatt schon in `onsubmit` zu, nähme es das Formular mit, und nichts würde gesichert. */
	const freigaben_sichern: SubmitFunction = (hinaus) => {
		ziel = null;
		return aktion(hinaus);
	};

	function widerruf_bestaetigt() {
		if (!widerrufen) return;
		widerruf_id = widerrufen.id;
		widerrufen = null;
		void tick().then(() => form_widerrufen?.requestSubmit());
	}

	const kopfzeile = (s: string) => `Authorization: Bearer ${s}`;
</script>

{#snippet schluesseltext(s: PageData['schluessel'][number])}
	<span class="spalte">
		<span>{s.name}</span>
		<span class="klein">{s.anfang}… · {s.freigaben ? 'Home Assistant' : bereich_name(s.bereich)} · {zuletzt(s.zuletztBenutztAm)}</span>
		{#if s.bereich === 'haushalt' && !s.fuer}
			<button type="button" class="textknopf treffziel akzent" onclick={() => (ziel = s)}>
				{s.freigaben ? 'Freigaben ändern' : 'Zugriff einschränken'}
			</button>
		{/if}
	</span>
{/snippet}

{#snippet manuell(wert: string)}
	<p class="fussnote" use:statusmeldung>Die Zwischenablage ist gesperrt. Tippe ins Feld und wähle „Kopieren“.</p>
	<input class="zeile mono manuell" aria-label="Zum Kopieren" readonly value={wert} onclick={(e) => e.currentTarget.select()} />
{/snippet}

	{#if form?.neu}
		<section>
			<h2>Neuer Schlüssel „{form.neu.name}“ ({bereich_name(form.neu.bereich)})</h2>
			<div class="karte">
				<p class="zeile schluessel">{form.neu.klartext}</p>
				<button type="button" class="zeile akzent knopfzeile" onclick={() => kopieren(form!.neu!.klartext, 'schluessel')}>
					<span>Schlüssel kopieren</span>
					<span class="wert">{kopiert === 'schluessel' ? 'Kopiert' : ''}</span>
				</button>
				{#if form.neu.bereich === 'haushalt' && data.direkt}
					{@const direkt = data.direkt}
					<button type="button" class="zeile knopfzeile" onclick={() => kopieren(direkt, 'direkt')}>
						<span class="mono">{direkt}</span>
						<span class="wert akzent">{kopiert === 'direkt' ? 'Kopiert' : 'Adresse kopieren'}</span>
					</button>
				{/if}
			</div>
			{#if von_hand === 'schluessel'}
				{@render manuell(form.neu.klartext)}
			{:else if von_hand === 'direkt' && data.direkt}
				{@render manuell(data.direkt)}
			{/if}
			{#if form.neu.bereich === 'haushalt' && data.direkt}
				<p class="fussnote">
					Trage die Serveradresse ohne API-Pfad ein. Sie muss von der anderen App aus erreichbar sein.
					Auf einem anderen Rechner verweist <code>localhost</code> auf diesen selbst.
				</p>
			{/if}
			<p class="fussnote warnung">
				Nur jetzt zu sehen. Gleich einsetzen – Styr speichert ihn nicht im Klartext und
				kann ihn später nicht mehr zeigen.
			</p>
		</section>
	{/if}

	<section>
		<h2>Deine Schlüssel</h2>
		<div class="karte">
			{#each data.schluessel as s (s.id)}
				<div class="zeile">
					{@render schluesseltext(s)}
					<button type="button" class="textknopf treffziel rot" onclick={() => (widerrufen = { id: s.id, name: s.name })}>
						Widerrufen
					</button>
				</div>
			{/each}
			{#if data.schluessel.length < data.hoechstens}
				<button
					type="button"
					class="zeile akzent knopfzeile"
					onclick={() => blatt_oeffnen()}
				>
					Neuer Schlüssel …
				</button>
				{#if data.direkt}
					<button type="button" class="zeile akzent knopfzeile" onclick={() => blatt_oeffnen(true)}>
						Für Home Assistant …
					</button>
				{/if}
			{/if}
		</div>
		{#if form?.fehler}
			<p class="fussnote fehler" role="alert">{form.fehler}</p>
		{:else}
			<p class="fussnote">
				Ein Schlüssel mit Bereich „Nur Einkaufsliste“ liest und schreibt nur die Einkaufsliste
				(<code>/api/liste</code>). „Haushalt (API v1)“ öffnet zusätzlich die vollständige Schnittstelle
				<code>/api/v1/</code>, auch für Änderungen. Für Home Assistant kannst du die Freigaben einzeln wählen.
			</p>
		{/if}
	</section>

	{#if data.systemSchluessel.length > 0}
		<section>
			<h2>Integrationen (Systemschlüssel)</h2>
			<div class="karte">
				{#each data.systemSchluessel as s (s.id)}
					<div class="zeile">
						{@render schluesseltext(s)}
						<button type="button" class="textknopf treffziel rot" onclick={() => (widerrufen = { id: s.id, name: s.name })}>
							Widerrufen
						</button>
					</div>
				{/each}
			</div>
			<p class="fussnote">
				Automatisch verwaltete Schlüssel ohne zugeordnete Person (z. B. für die Home-Assistant-App). Nach dem
				Widerrufen braucht die Integration einen neuen Schlüssel oder einen App-Neustart.
			</p>
		</section>
	{/if}

	{#if data.adresse}
		{@const adresse = data.adresse}
		<section>
			<h2>Kurzbefehl „Auf die Liste“</h2>
			<ol class="anleitung">
				<li>In der App <strong>Kurzbefehle</strong> einen neuen Kurzbefehl anlegen und <strong>„Auf die Liste“</strong> nennen. Der Name ist zugleich der Satz für Siri.</li>
				<li>Aktion <strong>„Nach Eingabe fragen“</strong>, Frage „Was fehlt?“.</li>
				<li>
					Aktion <strong>„Inhalte von URL abrufen“</strong> mit der Adresse unten. Aufklappen: Methode
					<strong>POST</strong>, unter Header <code>Authorization</code> mit dem Wert <code>Bearer </code> und
					dem Schlüssel, Anfragetext <strong>JSON</strong> mit dem Feld <code>eingabe</code> = „Eingabe“.
				</li>
				<li>Aktion <strong>„Wörterbuchwert abrufen“</strong>, Schlüssel <code>text</code>.</li>
				<li>Aktion <strong>„Text sprechen“</strong> mit dem Wörterbuchwert.</li>
			</ol>
			<p class="fussnote">
					„Hey Siri, auf die Liste“ – „Milch, Butter und zwei Liter Sahne“. Aufzählungen werden getrennt, was schon
					offen auf der Liste steht, kommt nicht doppelt dazu. Für „Was steht auf der Liste?“ dieselbe Adresse mit
					Methode <strong>GET</strong>, ohne Anfragetext. Das iPhone muss Styr unter dieser Adresse erreichen.
			</p>
			<div class="karte">
				<button type="button" class="zeile knopfzeile" onclick={() => kopieren(adresse, 'adresse')}>
					<span class="mono">{data.adresse}</span>
					<span class="wert akzent">{kopiert === 'adresse' ? 'Kopiert' : 'Kopieren'}</span>
				</button>
			</div>
			{#if von_hand === 'adresse'}
				{@render manuell(adresse)}
			{/if}
		</section>

		<section>
			<h2>Für andere Geräte</h2>
			<p class="fussnote mono beispiel">
				curl -X POST {data.adresse} \<br />
				&nbsp;&nbsp;-H '{kopfzeile('styr_…')}' \<br />
				&nbsp;&nbsp;-H 'Content-Type: application/json' \<br />
				&nbsp;&nbsp;-d '{'{'}"eingabe": "Milch"{'}'}'
			</p>
			<p class="fussnote">
				Die Antwort enthält immer ein Feld <code>text</code> zum Vorlesen. Formulardaten statt JSON werden
				abgewiesen.
			</p>
		</section>

	{:else}
		<section>
			<h2>Direkter Zugriff</h2>
			<p class="fussnote">
				{braucht_adresse('Kurzbefehle und Geräte außerhalb von Home Assistant brauchen')}
				Die Adresse von Home Assistant führt nur zur Oberfläche.
			</p>
		</section>
	{/if}

<form method="POST" action={pfad('/einstellungen/kurzbefehle?/anlegen')} use:enhance={aktion} bind:this={form_anlegen} hidden>
	<input type="hidden" name="name" value={name_wert} />
	<input type="hidden" name="bereich" value={bereich_wert} />
	{#if fuer_home_assistant}
		<input type="hidden" name="home_assistant" value="ja" />
		{#each FELDER as feld}
			{#if wahl[feld]}<input type="hidden" name={feld} value="on" />{/if}
		{/each}
	{/if}
</form>
<form method="POST" action={pfad('/einstellungen/kurzbefehle?/widerrufen')} use:enhance={aktion} bind:this={form_widerrufen} hidden>
	<input type="hidden" name="id" value={widerruf_id} />
</form>

<Formblatt fragt offen={blatt_offen} titel="Neuer Schlüssel" klein tippen onschliessen={() => (blatt_offen = false)}>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="neuer-schluessel-form" class="kopfknopf fett">Anlegen</button>
	{/snippet}
	<form id="neuer-schluessel-form" onsubmit={anlegen}>
		<div class="blatt-karte">
			<label class="blatt-zeile">
				<span>Name</span>
				<input
					class="blatt-feld"
					type="text"
					bind:value={name_wert}
					placeholder="Kurzbefehl iPhone"
					maxlength="60"
					autocomplete="off"
				/>
			</label>
			{#if !fuer_home_assistant}
			<label class="blatt-zeile">
				<span>Bereich</span>
				<select bind:value={bereich_wert}>
					{#each BEREICHE as b (b.schluessel)}
						<option value={b.schluessel}>{b.name}</option>
					{/each}
				</select>
			</label>
			{/if}
		</div>
		{#if fuer_home_assistant}
			<HaFreigaben bind:wahl />
		{:else if bereich_wert !== 'alles'}
			<p class="blatt-fussnote">
				{#if bereich_wert === 'haushalt'}
					Vollständiger Zugriff auf <code>/api/v1/</code> (Einkaufsliste, Vorrat, Essensplan, Rezepte, Ereignisse),
					z. B. für die Home-Assistant-Integration.
				{:else}
					Nur Einkaufsliste lesen und eintragen (<code>/api/liste</code>), etwa für Siri-Kurzbefehle.
				{/if}
			</p>
		{/if}
	</form>
</Formblatt>

<!-- Ohne Freigaben schränkt schon das Sichern der Vorgabe den Schlüssel ein. -->
<Formblatt fragt offen={ziel !== null} titel="Home Assistant" ruht={ziel && !ziel.freigaben ? false : 'unveraendert'} onschliessen={() => (ziel = null)}>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="ha-freigaben" class="kopfknopf fett">Sichern</button>
	{/snippet}
	{#if ziel}
		{#key ziel.id}
			<form id="ha-freigaben" method="POST" action={pfad('/einstellungen/kurzbefehle?/freigaben')} use:enhance={freigaben_sichern}>
				<input type="hidden" name="id" value={ziel.id} />
				<input type="hidden" name="vorher" value={stand(ziel.freigaben)} />
				<p class="blatt-fussnote">Zugang „{ziel.name}“</p>
				{#if !ziel.freigaben}
					<p class="blatt-fussnote">Mit dem Sichern gilt dieser Schlüssel nur noch für Home Assistant. Andere Programme brauchen einen eigenen Schlüssel.</p>
				{/if}
				<HaFreigaben anfang={ziel.freigaben ?? STANDARD} />
			</form>
		{/key}
	{/if}
</Formblatt>

<Aktionsblatt
	offen={widerrufen !== null}
	nachricht={`„${widerrufen?.name ?? ''}“ hört sofort auf zu funktionieren. Wer ihn verwendet, braucht dann einen neuen Schlüssel.`}
	aktionen={[{ text: 'Schlüssel widerrufen', zerstoerend: true, tun: widerruf_bestaetigt }]}
	onabbrechen={() => (widerrufen = null)}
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
	}

	.knopfzeile {
		width: 100%;
		background: none;
		border: none;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.knopfzeile:active {
		background: var(--flaeche-gedrueckt);
	}

	.spalte {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}

	.klein {
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.akzent {
		color: var(--akzent);
	}

	.rot {
		color: var(--schwere-kritisch);
	}

	.wert {
		color: var(--text-zweit);
		flex: 0 0 auto;
	}

	.wert.akzent {
		color: var(--akzent);
	}

	.textknopf {
		background: none;
		border: none;
		font: inherit;
		font-size: var(--unterzeile);
		cursor: pointer;
		padding: 0 var(--raum-1);
	}

	.manuell {
		width: 100%;
		background: var(--flaeche);
		border: none;
		border-radius: var(--radius);
	}

	.schluessel,
	.mono {
		font-family: ui-monospace, monospace;
		font-size: var(--unterzeile);
		word-break: break-all;
		user-select: all;
		-webkit-user-select: all;
	}

	.fussnote {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: var(--raum-2) var(--raum-4) 0;
	}

	.warnung {
		color: var(--schwere-warnung);
	}

	.fehler {
		color: var(--schwere-kritisch);
	}

	.beispiel {
		padding-top: 0;
		user-select: text;
	}

	.anleitung {
		margin: 0;
		padding: 0 var(--raum-4) 0 calc(var(--raum-4) + 1.2em);
		display: flex;
		flex-direction: column;
		gap: var(--raum-2);
		font-size: var(--unterzeile);
		line-height: 1.45;
	}

	code {
		font-family: ui-monospace, monospace;
		font-size: 0.92em;
		background: var(--flaeche);
		padding: 0 0.25em;
		border-radius: 4px;
	}
</style>
