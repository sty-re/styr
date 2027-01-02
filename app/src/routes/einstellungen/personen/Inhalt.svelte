<script lang="ts">
	import { ansagen } from '#lib/ansage';
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { einstellungs_aktion } from '#lib/einstellungen';
	import { pfad } from '#lib/pfad';
	import Aktionsblatt from '#lib/components/Aktionsblatt.svelte';
	import Plakette from '#lib/components/Plakette.svelte';
	import type { ActionData, PageData } from './$types';

	/**
	 * Personen und Einladungen. „Person einladen“ erzeugt einen Link, der
	 * sieben Tage und einmal gilt; der Link steht nur direkt nach dem
	 * Anlegen da (gespeichert ist sein Hash). Offene Einladungen lassen
	 * sich zurückziehen.
	 *
	 * Ein Tippen auf eine andere Person öffnet ein Aktionsblatt: ein Link
	 * zum neuen Passwort (styr-intern #93, nur lokale Konten, 24 Stunden) und „Aus dem
	 * Haushalt entfernen“ (styr-intern #94) mit eigener Rückfrage. Entfernte stehen
	 * darunter und lassen sich mit einem Tippen zurückholen.
	 */
	let { data, form }: { data: PageData; form: ActionData | null } = $props();

	/* Als Seite (+page.svelte) und im Einstellungsblatt. */
	const aktion = einstellungs_aktion();

	let form_einladen: HTMLFormElement | undefined = $state();
	let form_widerrufen: HTMLFormElement | undefined = $state();
	let form_person: HTMLFormElement | undefined = $state();
	let zurueckziehen = $state<{ id: string; bis: string } | null>(null);
	let id_wert = $state('');
	let kopiert = $state(false);

	type Person = PageData['personen'][number];
	/** Die Person, deren Aktionsblatt offen ist. */
	let gewaehlt = $state<Person | null>(null);
	/** Rückfrage vor dem Entfernen. */
	let entfernen = $state<Person | null>(null);
	let person_id = $state('');
	let person_aktion = $state('entfernen');

	const einladung = $derived(form && 'einladung' in form ? form.einladung : null);
	const passwort_link = $derived(form && 'passwort_link' in form ? form.passwort_link : null);
	const neu = $derived(einladung ?? passwort_link);
	const tag = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long' });
	const zeit = new Intl.DateTimeFormat('de-DE', { weekday: 'long', hour: '2-digit', minute: '2-digit' });

	function person_senden(id: string, aktion: 'entfernen' | 'zurueckholen' | 'passwort_link') {
		person_id = id;
		person_aktion = aktion;
		void tick().then(() => form_person?.requestSubmit());
	}

	const blatt_aktionen = $derived(
		gewaehlt
			? [
					...(gewaehlt.passwort
						? [
								{
									text: 'Link zum neuen Passwort …',
									tun: () => {
										const p = gewaehlt!;
										gewaehlt = null;
										person_senden(p.id, 'passwort_link');
									}
								}
							]
						: []),
					{
						text: 'Aus dem Haushalt entfernen …',
						zerstoerend: true,
						tun: () => {
							entfernen = gewaehlt;
							gewaehlt = null;
						}
					}
				]
			: []
	);
	const ingressHinweis = $derived(
		(form && 'ingressHinweis' in form && typeof form.ingressHinweis === 'string'
			? form.ingressHinweis
			: null) ?? data.ingressHinweis
	);
	const datum = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'long' });
	const kann_teilen = typeof navigator !== 'undefined' && typeof navigator.share === 'function';

	async function kopieren(text: string) {
		try {
			await navigator.clipboard.writeText(text);
			kopiert = true;
			ansagen('Kopiert');
			setTimeout(() => (kopiert = false), 2000);
		} catch {
			// Ohne Zwischenablage bleibt die Adresse zum Markieren stehen.
		}
	}

	async function teilen(adresse: string) {
		try {
			await navigator.share({ title: passwort_link ? 'Neues Passwort für Styr' : 'Einladung zu Styr', url: adresse });
		} catch {
			// Abgebrochen oder nicht erlaubt: Die Adresse steht weiter da.
		}
	}

	function zurueckziehen_bestaetigt() {
		if (!zurueckziehen) return;
		id_wert = zurueckziehen.id;
		zurueckziehen = null;
		void tick().then(() => form_widerrufen?.requestSubmit());
	}

	/** Gehört dem Haushalt, nicht der Person. Wer das nicht will, erneuert die Adresse oder trennt die Station selbst. */
	const bleibt = $derived(
		data.bleibt.abo && data.bleibt.stationen
			? 'Das Kalender-Abo läuft weiter, bis du seine Adresse erneuerst, die Scanstationen, bis du sie trennst.'
			: data.bleibt.abo
				? 'Das Kalender-Abo läuft weiter, bis du seine Adresse erneuerst.'
				: data.bleibt.stationen
					? 'Die Scanstationen laufen weiter, bis du sie trennst.'
					: null
	);
</script>

{#if neu}
	<section>
		<h2>{passwort_link ? `Link für ${passwort_link.fuer}` : 'Neue Einladung'}</h2>
		<div class="karte">
			<div class="zeile">
				<span class="mono">{neu.adresse}</span>
			</div>
			<div class="zeile knoepfe-zeile">
				{#if kann_teilen}
					<button type="button" class="textknopf treffziel akzent" onclick={() => teilen(neu.adresse)}>Teilen …</button>
				{/if}
				<button type="button" class="textknopf treffziel akzent" onclick={() => kopieren(neu.adresse)}>
					{kopiert ? 'Kopiert' : 'Kopieren'}
				</button>
			</div>
		</div>
		{#if passwort_link}
			<p class="fussnote">
				Gilt einmal und bis {zeit.format(new Date(passwort_link.bis))} Uhr. Wer ihn öffnet, setzt ein neues Passwort für
				{passwort_link.fuer}; danach ist {passwort_link.fuer} auf allen Geräten abgemeldet. Ein älterer Link gilt nicht mehr.
				Der Link erscheint nur jetzt.
			</p>
		{:else}
			<p class="fussnote">
				Gilt einmal und bis {datum.format(new Date(neu.bis))}. Wer den Link öffnet, legt damit ein Konto an.
				{#if einladung?.direktUeberOrigin}
					Der Link führt zur direkten Adresse von Styr (nicht über die Home-Assistant-Seitenleiste).
				{/if}
				Der Link erscheint nur jetzt.
			</p>
		{/if}
	</section>
{/if}

<section>
	<h2>Personen</h2>
	<div class="karte">
		{#each data.personen as p (p.id)}
			{#snippet inhalt()}
				<span class="person">
					<Plakette anzeigename={p.anzeigename} bildUrl={p.bildUrl} farbe={p.farbe} groesse={32} />
					<span class="spalte">
						<span>{p.anzeigename}{#if p.id === data.ich}<span class="gedaempft">{' (du)'}</span>{/if}</span>
						<span class="klein">{p.art ? `${p.benutzername} · ${p.art}` : p.benutzername}</span>
					</span>
				</span>
			{/snippet}
			{#if p.id === data.ich}
				<div class="zeile">{@render inhalt()}</div>
			{:else}
				<button type="button" class="zeile knopfzeile" aria-haspopup="dialog" onclick={() => (gewaehlt = p)}>
					{@render inhalt()}
				</button>
			{/if}
		{/each}
		{#if !data.ingressOhneOrigin}
			<button type="button" class="zeile akzent knopfzeile" onclick={() => form_einladen?.requestSubmit()}>
				Person einladen …
			</button>
		{/if}
	</div>
	{#if ingressHinweis}
		<p class="fussnote">{ingressHinweis}</p>
	{/if}
	{#if form && 'fehler' in form && form.fehler}
		<p class="fussnote fehler" role="alert">{form.fehler}</p>
	{/if}
</section>

{#if data.entfernt.length > 0}
	<section>
		<h2>Entfernt</h2>
		<div class="karte">
			{#each data.entfernt as p (p.id)}
				<div class="zeile">
					<span class="person entfernt">
						<Plakette anzeigename={p.anzeigename} bildUrl={p.bildUrl} farbe={p.farbe} groesse={32} />
						<span class="spalte">
							<span>{p.anzeigename}</span>
							<span class="klein">seit {tag.format(new Date(p.seit))}</span>
						</span>
					</span>
					<button type="button" class="textknopf treffziel akzent" onclick={() => person_senden(p.id, 'zurueckholen')}>
						Zurückholen
					</button>
				</div>
			{/each}
		</div>
		<p class="fussnote">
			Was sie eingekauft, gebucht und gekocht haben, bleibt mit ihrem Namen stehen. Anmelden können sie sich erst wieder,
			wenn sie zurückgeholt oder eingeladen werden.
		</p>
	</section>
{/if}

{#if data.einladungen.length > 0}
	<section>
		<h2>Offene Einladungen</h2>
		<div class="karte">
			{#each data.einladungen as e (e.id)}
				<div class="zeile">
					<span class="spalte">
						<span>Gilt bis {datum.format(new Date(e.bis))}</span>
						{#if e.von}<span class="klein">von {e.von}</span>{/if}
					</span>
					<button type="button" class="textknopf treffziel rot" onclick={() => (zurueckziehen = e)}>Zurückziehen</button>
				</div>
			{/each}
		</div>
	</section>
{/if}

<form method="POST" action={pfad('/einstellungen/personen?/einladen')} use:enhance={aktion} bind:this={form_einladen} hidden></form>
<form
	method="POST"
	action={pfad(`/einstellungen/personen?/${person_aktion}`)}
	use:enhance={aktion}
	bind:this={form_person}
	hidden
>
	<input type="hidden" name="id" value={person_id} />
</form>
<form method="POST" action={pfad('/einstellungen/personen?/widerrufen')} use:enhance={aktion} bind:this={form_widerrufen} hidden>
	<input type="hidden" name="id" value={id_wert} />
</form>

<Aktionsblatt
	offen={zurueckziehen !== null}
	nachricht="Der Link funktioniert danach nicht mehr."
	aktionen={[{ text: 'Einladung zurückziehen', zerstoerend: true, tun: zurueckziehen_bestaetigt }]}
	onabbrechen={() => (zurueckziehen = null)}
/>

<Aktionsblatt offen={gewaehlt !== null} nachricht={gewaehlt?.anzeigename} aktionen={blatt_aktionen} onabbrechen={() => (gewaehlt = null)} />

<Aktionsblatt
	offen={entfernen !== null}
	nachricht={entfernen
		? `${entfernen.anzeigename} wird auf allen Geräten abgemeldet, Kurzbefehle und Mitteilungen enden. Einkäufe, Buchungen und Rezepte bleiben mit dem Namen stehen.${entfernen.verbindet.length ? ` Die Verbindung mit ${entfernen.verbindet.join(' und ')} hat ${entfernen.anzeigename} eingerichtet. Danach einmal neu verbinden.` : ''}${bleibt ? ` ${bleibt}` : ''}`
		: undefined}
	aktionen={entfernen
		? [
				{
					text: `${entfernen.anzeigename} entfernen`,
					zerstoerend: true,
					tun: () => {
						const p = entfernen!;
						entfernen = null;
						person_senden(p.id, 'entfernen');
					}
				}
			]
		: []}
	onabbrechen={() => (entfernen = null)}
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
	.knoepfe-zeile {
		justify-content: flex-start;
		gap: var(--raum-4);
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
	.entfernt {
		color: var(--text-zweit);
	}
	.entfernt :global(.plakette) {
		filter: grayscale(1);
		opacity: 0.6;
	}
	/* Die Linie beginnt beim Namen, nicht unter dem Bild. */
	.zeile:has(> .person) {
		--trenner-links: calc(var(--raum-4) + 32px + var(--raum-3));
	}
	.person {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		min-width: 0;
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
	.gedaempft {
		color: var(--text-zweit);
	}
	.akzent {
		color: var(--akzent);
	}
	.rot {
		color: var(--schwere-kritisch);
	}
	.textknopf {
		background: none;
		border: none;
		font: inherit;
		font-size: var(--unterzeile);
		cursor: pointer;
		padding: 0;
		flex: 0 0 auto;
	}
	.mono {
		font-family: ui-monospace, monospace;
		font-size: var(--fussnote);
		word-break: break-all;
		user-select: all;
		-webkit-user-select: all;
	}
	.fussnote {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: var(--raum-2) var(--raum-4) 0;
	}
	.fehler {
		color: var(--schwere-kritisch);
	}
</style>
