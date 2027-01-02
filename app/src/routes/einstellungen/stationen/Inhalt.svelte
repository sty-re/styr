<script lang="ts">
	import { ansagen } from '#lib/ansage';
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { einstellungs_aktion } from '#lib/einstellungen';
	import { braucht_adresse } from '#lib/ha_app';
	import { pfad } from '#lib/pfad';
	import { code128 } from '#lib/strichcode';
	import { ort_name } from '#lib/orte';
	import Aktionsblatt from '#lib/components/Aktionsblatt.svelte';
	import Eingabedialog from '#lib/components/Eingabedialog.svelte';
	import Strichcode from '#lib/components/Strichcode.svelte';
	import type { ActionData, PageData } from './$types';

	/**
	 * Scanstationen (2026-12-06, styr-intern #74). Ein Gerät an der Wand meldet
	 * sich nicht als Person an, sondern wird einmal gekoppelt: Styr zeigt
	 * einen Code, der zehn Minuten und einmal gilt. Das Gerät öffnet die
	 * Adresse mit dem Code, oder der Scanner der Koppelseite liest den
	 * Strichcode. Danach darf das Gerät nur die Station.
	 */
	let { data, form }: { data: PageData; form: ActionData | null } = $props();

	/* Als Seite (+page.svelte) und im Einstellungsblatt. */
	const aktion = einstellungs_aktion();

	let namensdialog = $state(false);
	let entfernen = $state<{ id: string; name: string } | null>(null);
	let kopiert = $state(false);
	let form_anlegen: HTMLFormElement | undefined = $state();
	let form_koppeln: HTMLFormElement | undefined = $state();
	let form_entfernen: HTMLFormElement | undefined = $state();
	let name_wert = $state('');
	let id_wert = $state('');

	const uhrzeit = new Intl.DateTimeFormat('de-DE', { hour: '2-digit', minute: '2-digit' });
	const datum = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'short' });
	function gesehen(iso: string | null) {
		if (!iso) return 'noch nie gesehen';
		const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
		if (min < 2) return 'gerade eben gesehen';
		if (min < 60) return `vor ${min} Min. gesehen`;
		if (min < 24 * 60) return `vor ${Math.round(min / 60)} Std. gesehen`;
		return `zuletzt am ${datum.format(new Date(iso))}`;
	}

	const koppel = $derived(form && 'koppeln' in form ? form.koppeln : null);
	const koppel_name = $derived(data.stationen.find((s) => s.id === koppel?.id)?.name ?? '');

	async function anlegen(name: string) {
		namensdialog = false;
		name_wert = name;
		await tick();
		form_anlegen?.requestSubmit();
	}

	async function koppeln(id: string) {
		id_wert = id;
		await tick();
		form_koppeln?.requestSubmit();
	}

	function entfernen_bestaetigt() {
		if (!entfernen) return;
		id_wert = entfernen.id;
		entfernen = null;
		void tick().then(() => form_entfernen?.requestSubmit());
	}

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
</script>

{#if koppel}
	<section>
		<h2>„{koppel_name}“ koppeln</h2>
		<div class="karte">
			<div class="koppel">
				<Strichcode bild={code128(koppel.strichcode)} beschriftung="Koppelcode {koppel.code}" modul_mm={0.3} hoehe_mm={16} />
				<p class="code">{koppel.code}</p>
			</div>
			{#if koppel.adresse}
				{@const adresse = koppel.adresse}
				<button type="button" class="zeile knopfzeile" onclick={() => kopieren(adresse)}>
					<span class="mono">{adresse}</span>
					<span class="wert akzent">{kopiert ? 'Kopiert' : 'Kopieren'}</span>
				</button>
			{/if}
		</div>
		<p class="fussnote">
			Gilt einmal und bis {uhrzeit.format(new Date(koppel.bis))} Uhr. An der Station die Koppelseite öffnen und den
			Strichcode vor den Scanner halten{koppel.adresse ? ', den Code eintippen oder die Adresse dort öffnen' : ' oder den Code eintippen'}. Ein schon
			gekoppeltes Gerät dieser Station ist danach draußen.
		</p>
	</section>
{/if}

<section>
	<h2>Stationen</h2>
	<div class="karte">
		{#each data.stationen as s (s.id)}
			<div class="zeile">
				<span class="spalte">
					<span>{s.name}</span>
					<span class="klein">
						{ort_name(data.orte, s.ort)} ·
						{#if s.gekoppelt}{gesehen(s.zuletztGesehen)}{:else}nicht gekoppelt{/if}
					</span>
				</span>
				<span class="knoepfe">
					<button type="button" class="textknopf treffziel akzent" onclick={() => koppeln(s.id)}>
						{s.gekoppelt ? 'Neu koppeln' : 'Koppeln'}
					</button>
					<button type="button" class="textknopf treffziel rot" onclick={() => (entfernen = { id: s.id, name: s.name })}>
						Entfernen
					</button>
				</span>
			</div>
		{/each}
		<button type="button" class="zeile akzent knopfzeile" onclick={() => (namensdialog = true)}>Neue Station …</button>
	</div>
	{#if form && 'fehler' in form && form.fehler}
		<p class="fussnote fehler" role="alert">{form.fehler}</p>
	{:else}
		<p class="fussnote">
			Eine gekoppelte Station braucht keine Anmeldung und kommt nur an die Stationsseite, nicht an den Rest
			von Styr. Wer davorsteht, kann buchen, zuordnen und Lebensmittel anlegen. Im Vorrat steht dann der Name
			der Station, keine Person.
		</p>
	{/if}
</section>

{#if data.ohne_adresse}
	<section>
		<h2>Direkter Zugriff</h2>
		<p class="fussnote">{braucht_adresse('Eine Scanstation braucht')}</p>
	</section>
{/if}

<section>
	<h2>Codes</h2>
	<div class="karte">
		<a class="zeile knopfzeile akzent" href={pfad('/vorrat/codes')}>Alle Codes …</a>
	</div>
	<p class="fussnote">Falsch zugeordnete Codes und falsch benannte Lebensmittel korrigieren.</p>
</section>

<form method="POST" action={pfad('/einstellungen/stationen?/anlegen')} use:enhance={aktion} bind:this={form_anlegen} hidden>
	<input type="hidden" name="name" value={name_wert} />
	<input type="hidden" name="ort" value={data.orte[0]?.schluessel ?? ''} />
</form>
<form method="POST" action={pfad('/einstellungen/stationen?/koppeln')} use:enhance={aktion} bind:this={form_koppeln} hidden>
	<input type="hidden" name="id" value={id_wert} />
</form>
<form method="POST" action={pfad('/einstellungen/stationen?/entfernen')} use:enhance={aktion} bind:this={form_entfernen} hidden>
	<input type="hidden" name="id" value={id_wert} />
</form>

<Eingabedialog
	offen={namensdialog}
	titel="Neue Station"
	text="Wie heißt sie? Der Name steht oben an der Station und im Vorrat bei jeder Buchung."
	wert=""
	platzhalter="Vorratsraum"
	aktion="Anlegen"
	onsichern={anlegen}
	onschliessen={() => (namensdialog = false)}
/>

<Aktionsblatt
	offen={entfernen !== null}
	nachricht={`„${entfernen?.name ?? ''}“ hört sofort auf zu funktionieren. Das Gerät zeigt dann wieder die Koppelseite. Gebuchtes bleibt.`}
	aktionen={[{ text: 'Station entfernen', zerstoerend: true, tun: entfernen_bestaetigt }]}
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
	.knopfzeile {
		width: 100%;
		background: none;
		border: none;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}
	a.knopfzeile {
		text-decoration: none;
	}
	.knopfzeile:active {
		background: var(--flaeche-gedrueckt);
	}
	.spalte {
		display: flex;
		flex-direction: column;
		min-width: 0;
	}
	.knoepfe {
		display: flex;
		gap: var(--raum-2);
		flex: 0 0 auto;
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
		flex: 0 0 auto;
	}
	.textknopf {
		background: none;
		border: none;
		font: inherit;
		font-size: var(--unterzeile);
		cursor: pointer;
		padding: 0 var(--raum-1);
	}
	.koppel {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--raum-2);
		padding: var(--raum-4);
		background: #fff;
	}
	.code {
		margin: 0;
		font-family: ui-monospace, monospace;
		font-size: var(--titel-3);
		letter-spacing: 0.08em;
		color: #000;
		user-select: all;
		-webkit-user-select: all;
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
