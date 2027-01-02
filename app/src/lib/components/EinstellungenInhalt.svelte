<script lang="ts">
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { AKZENTE, STANDARD_AKZENT } from '#lib/akzente';
	import { einstellungs_aktion, rahmen_holen, type EinstellungenDaten } from '#lib/einstellungen';
	import { vom_konto_abmelden } from '#lib/push';
	import { nachsenden, wartende } from '#lib/warteschlange.svelte';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { uebernehmen } from '#lib/netz';
	import { ohne_basis, pfad } from '#lib/pfad';
	import { nachholen, ungesichert, vergessen } from '#lib/rezept_leitung';
	import Aktionsblatt from './Aktionsblatt.svelte';
	import Plakette from './Plakette.svelte';
	import Schalter from './Schalter.svelte';
	import Symbol from './Symbol.svelte';

	/**
	 * Der Inhalt der Einstellungen (2026-12-04 aus der Seite gelöst): als
	 * eigene Seite unter /einstellungen und als Blatt, das vom Avatar aus
	 * herunterfährt (EinstellungenBlatt.svelte).
	 *
	 * `kompakt` ist das Blatt: ohne großes Profilbild (der Avatar steht
	 * oben rechts), ohne Erklärzeilen, die Verweise in einer Karte – so
	 * passt alles ohne Scrollen auf ein iPhone.
	 */
	let { daten, kompakt = false }: { daten: EinstellungenDaten; kompakt?: boolean } = $props();

	const benutzer = $derived(page.data.benutzer);

	/* --- Akzentfarbe ---------------------------------------------- */

	/**
	 * Die Farbe wechselt beim Tippen sofort, nicht erst nach der Antwort
	 * des Servers – sonst wirkt die Auswahl träge. Schlägt das Speichern
	 * fehl, springt sie zurück und es steht da, warum.
	 */
	let gewaehlt: string | null = $state(null);
	let akzent_fehler: string | null = $state(null);
	const aktuell = $derived(gewaehlt ?? benutzer?.akzent ?? STANDARD_AKZENT);

	const stationen_text = $derived(
		daten.stationen === 0 ? 'Keine' : daten.stationen === 1 ? '1 Station' : `${daten.stationen} Stationen`
	);
	const lagerorte_text = $derived(`${daten.lagerorte} Orte`);
	const personen_text = $derived(daten.personen === 1 ? '1 Person' : `${daten.personen} Personen`);
	const profil_text = $derived(daten.anmeldung === 'Passwort' ? 'Bild und Passwort' : 'Bild');
	const waagen_text = $derived(
		daten.waagen === 0 ? 'Keine' : daten.waagen === 1 ? '1 Waage' : `${daten.waagen} Waagen`
	);
	/** Nur, wozu oben auch eine Zeile steht: Stationen und Waagen sind ab Werk aus. */
	const vorrat_text = $derived(
		[
			'Wo Vorräte liegen.',
			daten.stationen !== null && 'Ein festes Gerät mit Scanner am Vorrat, ohne eigene Anmeldung koppeln.',
			daten.waagen !== null && `Die Küchenwaage ${daten.stationen === null ? '' : 'ebenfalls '}ohne eigene Anmeldung koppeln.`
		]
			.filter(Boolean)
			.join(' ')
	);
	const schluessel_text = $derived(
		daten.schluessel === 0 ? 'Keine' : daten.schluessel === 1 ? '1 Schlüssel' : `${daten.schluessel} Schlüssel`
	);

	/* --- Rezepte (2026-12-06) ---------------------------------------- *
	 * Schritte abhaken: Entwurf „C“, nur für wer es will. Der Wert
	 * kommt aus dem Layout (page.data.benutzer), gesichert wird sofort. */
	let schritte_form: HTMLFormElement | undefined = $state();
	/* Scheitert das Speichern, springt der Schalter zurück (styr-intern #37). */
	let schalter_neu = $state(0);
	const aktion_schritte = einstellungs_aktion('der Schalter', () => schalter_neu++, true);
	function schritte_geschaltet(e: Event) {
		if (!schritte_form) return;
		(schritte_form.elements.namedItem('an') as HTMLInputElement).value = (e.target as HTMLInputElement).checked
			? 'an'
			: 'aus';
		schritte_form.requestSubmit();
	}

	/** Im Blatt öffnen die Verweise das Untermenü dort, statt die Seite zu wechseln. */
	const rahmen = rahmen_holen();
	function verweis_tippen(e: MouseEvent) {
		if (!rahmen || e.metaKey || e.ctrlKey || e.shiftKey) return;
		e.preventDefault();
		rahmen.oeffnen(ohne_basis(new URL((e.currentTarget as HTMLAnchorElement).href).pathname));
	}

	/* Das Abmelden samt den Mitteilungen dieses Geräts steht in lib/push.ts.
	   Ohne JavaScript geht das Formular ab, nur ohne Endpunkt. */
	/** Liegen Rezeptänderungen nur in diesem Gerät? Mit dem Abmelden gehen sie, also vorher fragen. */
	let frage = $state<{ text: string; trotzdem: () => void } | null>(null);
	let meldet_ab = $state(false);
	async function abmelden_absenden(e: SubmitEvent) {
		e.preventDefault();
		if (!benutzer || meldet_ab) return;
		meldet_ab = true;
		// Vielleicht geht noch alles hoch. Ein Server, der nicht antwortet, hält das Abmelden nicht auf.
		await Promise.race([Promise.all([nachholen(benutzer.id, (text) => hinweis_zeigen({ text }, 5000)), nachsenden()]), new Promise((r) => setTimeout(r, 4000))]);
		const haken = wartende();
		if (await ungesichert(benutzer.id)) {
			frage = { text: 'Änderungen an einem Rezept liegen nur auf diesem Gerät. Mit dem Abmelden sind sie weg.', trotzdem: () => abmelden(false) };
			meldet_ab = false;
		} else if (haken > 0) {
			// Er bleibt für diese Person im Gerät liegen. Für alle anderen steht die Sache weiter auf der Liste.
			frage = { text: `${haken === 1 ? 'Ein Haken ist noch nicht angekommen. Er geht' : `${haken} Haken sind noch nicht angekommen. Sie gehen`} erst hinaus, wenn du dich hier wieder anmeldest.`, trotzdem: () => abmelden(false) };
			meldet_ab = false;
		} else await abmelden(false);
	}
	async function abmelden(auf_jeden_fall: boolean) {
		meldet_ab = true;
		frage = null;
		if (benutzer && !(await vergessen(benutzer.id)) && !auf_jeden_fall) {
			frage = { text: 'Deine Rezeptänderungen ließen sich auf diesem Gerät nicht löschen. Wer es nach dir benutzt, könnte sie lesen.', trotzdem: () => abmelden(true) };
			meldet_ab = false;
			return;
		}
		const ab = await vom_konto_abmelden();
		if (ab === true) return location.assign(pfad('/abgemeldet'));
		meldet_ab = false;
		hinweis_zeigen({ text: ab ?? 'Keine Verbindung – du bist noch angemeldet.' });
	}
</script>

{#snippet verweis(href: string, text: string, wert: string)}
	<a class="zeile verweis" href={pfad(href)} onclick={verweis_tippen}>
		<span>{text}</span>
		<span class="wert gedaempft">{wert} <Symbol name="winkel-rechts" groesse="0.95em" /></span>
	</a>
{/snippet}

<div class="einstellungen" class:kompakt>
	<section>
		<h2>Angemeldet</h2>
		{#if !kompakt}
			<!-- Das Bild gehoert hierher und nicht in eine Zeile der Karte:
			     Es ist kein Wert zum Ablesen, sondern das Abbild der Person. -->
			<div class="profilkopf">
				<Plakette
					anzeigename={benutzer?.anzeigename}
					bildUrl={benutzer?.bildUrl ?? null}
					farbe={benutzer?.farbe}
					groesse={72}
				/>
			</div>
		{/if}
		<div class="karte">
			<div class="zeile">
				<span class="bezeichnung">Name</span>
				<span class="wert">{benutzer?.anzeigename ?? '–'}</span>
			</div>
			<div class="zeile">
				<span class="bezeichnung">Benutzer</span>
				<span class="wert">{benutzer?.benutzername ?? '–'}</span>
			</div>
			{@render verweis('/einstellungen/profil', 'Profil', profil_text)}
		</div>
		{#if daten.anmeldung && daten.anmeldung !== 'Passwort'}
			<p class="fussnote erklaerung">
				Die Anmeldung läuft über {daten.anmeldung}. Name und Zugang werden dort verwaltet.
			</p>
		{/if}
	</section>

	<section>
		<h2 id="akzent-titel{kompakt ? '-blatt' : ''}">Akzentfarbe</h2>
		<form
			method="POST"
			action={pfad('/einstellungen?/akzent')}
			class="karte farbwahl"
			aria-labelledby="akzent-titel{kompakt ? '-blatt' : ''}"
			use:enhance={({ formData }) => {
				const vorher = aktuell;
				const neu = String(formData.get('akzent'));
				gewaehlt = neu;
				akzent_fehler = null;
				document.documentElement.dataset.akzent = neu;
				return async (eingang) => {
					if (eingang.result.type === 'success') {
						// Im Blatt liegt die Aktion auf einem anderen Pfad
						// (/einstellungen); SvelteKit 3 würde dorthin wechseln.
						await uebernehmen(eingang, { reset: false, navigate: false });
					} else {
						document.documentElement.dataset.akzent = vorher;
						const { fehler } = ((eingang.result.type === 'failure' && eingang.result.data) || {}) as { fehler?: string };
						akzent_fehler = fehler ?? 'Die Farbe ließ sich nicht speichern. Bitte noch einmal.';
					}
					gewaehlt = null;
				};
			}}
		>
			{#each AKZENTE as farbe (farbe.schluessel)}
				{@const ist_aktiv = aktuell === farbe.schluessel}
				<button
					type="submit"
					name="akzent"
					value={farbe.schluessel}
					class="muster"
					aria-pressed={ist_aktiv}
					style="--muster-hell: {farbe.hell.akzent}; --muster-dunkel: {farbe.dunkel.akzent}"
				>
					<span class="kreis" aria-hidden="true">
						{#if ist_aktiv}
							<Symbol name="haken" groesse="22px" />
						{/if}
					</span>
					<span class="name">{farbe.name}</span>
				</button>
			{/each}
		</form>
		{#if akzent_fehler}
			<p class="fussnote fehler" role="alert">{akzent_fehler}</p>
		{:else}
			<p class="fussnote erklaerung">
				Gilt für dich auf jedem Gerät, auf dem du angemeldet bist. Die
				anderen behalten ihre eigene Farbe.
			</p>
		{/if}
	</section>

	<section>
		<h2>Rezepte</h2>
		<form
			method="POST"
			action={pfad('/einstellungen?/schritte')}
			use:enhance={aktion_schritte}
			bind:this={schritte_form}
			class="karte"
		>
			<input type="hidden" name="an" value={benutzer?.schritteAbhaken ? 'an' : 'aus'} />
			<div style="display: contents" onchange={schritte_geschaltet}>
				{#key schalter_neu}<Schalter text="Schritte abhaken" checked={benutzer?.schritteAbhaken ?? false} />{/key}
			</div>
		</form>
		<p class="fussnote erklaerung">
			Die Zubereitung wird zur Zeitleiste: Erledigte Schritte tippst du ab und siehst, wo du
			stehst. Gilt nur für dich.
		</p>
	</section>

	{#if kompakt}
		<section>
			<div class="karte">
				{#if daten.push}{@render verweis('/einstellungen/mitteilungen', 'Mitteilungen', daten.mitteilungen)}{/if}
				{@render verweis('/einstellungen/kalender', 'Kalender-Abo', daten.abo ? 'An' : 'Aus')}
				{@render verweis('/einstellungen/kurzbefehle', 'Siri und Kurzbefehle', schluessel_text)}
				{@render verweis('/einstellungen/verbindungen', 'Verbindungen', daten.verbindungen || 'Keine')}
				{@render verweis('/einstellungen/lagerorte', 'Lagerorte', lagerorte_text)}
				{#if daten.stationen !== null}{@render verweis('/einstellungen/stationen', 'Scanstationen', stationen_text)}{/if}
				{#if daten.waagen !== null}{@render verweis('/einstellungen/waagen', 'Waagen', waagen_text)}{/if}
				{@render verweis('/einstellungen/personen', 'Personen', personen_text)}
			</div>
		</section>
	{:else}
		<section>
			<!-- Ohne VAPID-Schlüssel auf dem Server bleibt nur der Kalender. -->
			<h2>{daten.push ? 'Mitteilungen und Kalender' : 'Kalender'}</h2>
			<div class="karte">
				{#if daten.push}{@render verweis('/einstellungen/mitteilungen', 'Mitteilungen', daten.mitteilungen)}{/if}
				{@render verweis('/einstellungen/kalender', 'Kalender-Abo', daten.abo ? 'An' : 'Aus')}
			</div>
			<p class="fussnote">
				{#if daten.push}Ob und wann Styr morgens sagt, was es zu essen gibt. Der Essensplan auf Wunsch im Kalender.{:else}Der Essensplan auf Wunsch im Kalender.{/if}
			</p>
		</section>

		<section>
			<h2>Siri und Kurzbefehle</h2>
			<div class="karte">
				{@render verweis('/einstellungen/kurzbefehle', 'Kurzbefehle', schluessel_text)}
			</div>
			<p class="fussnote">„Hey Siri, auf die Liste“ – eintragen und vorlesen lassen, ohne Styr zu öffnen.</p>
		</section>

		<section>
			<h2>Andere Apps</h2>
			<div class="karte">
				{@render verweis('/einstellungen/verbindungen', 'Verbindungen', daten.verbindungen || 'Keine')}
			</div>
			<p class="fussnote">Pleje für die Pflege von Haus und Geräten, Home Assistant für alles andere.</p>
		</section>

		<section>
			<h2>Vorrat</h2>
			<div class="karte">
				{@render verweis('/einstellungen/lagerorte', 'Lagerorte', lagerorte_text)}
				{#if daten.stationen !== null}{@render verweis('/einstellungen/stationen', 'Scanstationen', stationen_text)}{/if}
				{#if daten.waagen !== null}{@render verweis('/einstellungen/waagen', 'Waagen', waagen_text)}{/if}
			</div>
			<p class="fussnote">
				{vorrat_text}
			</p>
		</section>

		<section>
			<h2>Personen</h2>
			<div class="karte">
				{@render verweis('/einstellungen/personen', 'Personen', personen_text)}
			</div>
			<!-- In der Seitenleiste von Home Assistant gibt es den Link nicht immer. Wie es dort geht, sagt die Seite. -->
			<p class="fussnote">{page.data.basis ? 'Wer Styr mitbenutzt.' : 'Wer Styr mitbenutzt. Neue Personen kommen über einen Einladungslink dazu.'}</p>
		</section>
	{/if}

	{#if daten.abmelden}
		<section>
			<form method="POST" action={pfad('/abmelden')} onsubmit={abmelden_absenden}>
				<button type="submit" class="abmelden" disabled={meldet_ab}>Abmelden</button>
			</form>
			<p class="fussnote erklaerung">
				<!-- Leerraum am Anfang eines {#if} schneidet Svelte weg, deshalb steht er davor. -->
				{page.data.basis ? 'Danach gilt hier dein Konto aus Home Assistant, wenn es freigeschaltet ist.' : 'Danach ist auf diesem Gerät eine neue Anmeldung nötig.'}
				{#if daten.push}Mitteilungen kommen hier dann nicht mehr an.{/if}
			</p>
		</section>
	{/if}
</div>

<Aktionsblatt
	offen={frage !== null}
	nachricht={frage?.text}
	aktionen={[{ text: 'Trotzdem abmelden', zerstoerend: true, tun: () => frage?.trotzdem() }]}
	onabbrechen={() => (frage = null)}
/>

<style>
	section {
		margin-bottom: var(--raum-5);
	}

	.kompakt section {
		margin-bottom: var(--raum-4);
	}

	.kompakt section:last-child {
		margin-bottom: 0;
	}

	.kompakt .erklaerung {
		display: none;
	}

	h2 {
		font-size: var(--kopfzeile);
		font-weight: 600;
		line-height: 1.3;
		color: var(--text-zweit);
		padding: 2px var(--raum-4) var(--raum-2);
	}

	.profilkopf {
		display: grid;
		place-items: center;
		padding-bottom: var(--raum-4);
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
	}

	.bezeichnung {
		color: var(--text-zweit);
		font-size: var(--koerper);
	}

	.wert {
		font-size: var(--koerper);
		text-align: right;
	}

	.fussnote {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: var(--raum-2) var(--raum-4) 0;
	}

	.gedaempft {
		color: var(--text-zweit);
	}

	.verweis {
		font-size: var(--koerper);
		color: var(--text);
		text-decoration: none;
		-webkit-tap-highlight-color: transparent;
	}

	.verweis:active {
		background: var(--flaeche-gedrueckt);
	}

	.fehler {
		color: var(--schwere-kritisch);
	}

	/*
	 * Acht Farben in zwei Reihen zu vier – in einer Reihe wären es am
	 * iPhone keine 44 px Trefffläche mehr (accessibility.md). Unter jedem
	 * Kreis steht der Name: color.md › Inclusive color, Farbe allein
	 * trägt keine Information. Die gewählte trägt Häkchen und Ring, nicht
	 * nur einen anderen Ton.
	 */
	.farbwahl {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: var(--raum-2) 0;
		padding: var(--raum-3) var(--raum-2);
	}

	.muster {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 6px;
		min-height: var(--treffflaeche);
		padding: var(--raum-1) 0;
		background: none;
		border: none;
		font: inherit;
		color: var(--text-zweit);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.kreis {
		--muster: var(--muster-hell);
		display: grid;
		place-items: center;
		width: 32px;
		height: 32px;
		border-radius: var(--radius-rund);
		background: var(--muster);
		color: var(--text-auf-akzent);
	}

	@media (prefers-color-scheme: dark) {
		.kreis {
			--muster: var(--muster-dunkel);
		}
	}

	.muster[aria-pressed='true'] .kreis {
		box-shadow:
			0 0 0 2px var(--flaeche),
			0 0 0 4px var(--muster);
	}

	.name {
		font-size: var(--fussnote);
	}

	.muster[aria-pressed='true'] .name {
		color: var(--text);
		font-weight: 600;
	}

	.muster:active .kreis {
		transform: scale(0.92);
	}

	@media (prefers-reduced-motion: no-preference) {
		.kreis {
			transition: transform 0.1s ease-out;
		}
	}

	.abmelden {
		width: 100%;
		min-height: var(--zeile);
		background: var(--flaeche);
		border: none;
		border-radius: var(--radius);
		/* Abmelden ist keine Zerstoerung, aber auch nichts, worauf man
		   aus Versehen tippen soll – deshalb rot statt im Akzent. */
		color: var(--schwere-kritisch);
		font-size: var(--koerper);
		font-weight: 500;
		cursor: pointer;
	}

	.abmelden:active {
		background: var(--flaeche-gedrueckt);
	}
</style>
