<script lang="ts">
	import { tick } from 'svelte';
	import { enhance } from '$app/forms';
	import { einstellungs_aktion } from '#lib/einstellungen';
	import { pfad } from '#lib/pfad';
	import Aktionsblatt from '#lib/components/Aktionsblatt.svelte';
	import Eingabedialog from '#lib/components/Eingabedialog.svelte';
	import type { ActionData, PageData } from './$types';

	/**
	 * Küchenwaagen (2026-12-18, docs/waage.md). Gekoppelt wie eine
	 * Scanstation: Styr zeigt einen Code, der zehn Minuten und einmal gilt,
	 * und den tippt man an der Waage ein. Danach kommt die Waage nur an
	 * ihre eigene Schnittstelle, nicht an Styr.
	 */
	let { data, form }: { data: PageData; form: ActionData | null } = $props();

	/* Als Seite (+page.svelte) und im Einstellungsblatt. */
	const aktion = einstellungs_aktion();
	const aktion_firmware = einstellungs_aktion('die Firmware');

	let namensdialog = $state(false);
	let entfernen = $state<{ id: string; name: string } | null>(null);
	let zurueckziehen = $state<{ platine: string; name: string; fassung: string } | null>(null);
	let form_anlegen: HTMLFormElement | undefined = $state();
	let form_koppeln: HTMLFormElement | undefined = $state();
	let form_entfernen: HTMLFormElement | undefined = $state();
	let form_firmware: HTMLFormElement | undefined = $state();
	let form_zurueckziehen: HTMLFormElement | undefined = $state();
	let datei: HTMLInputElement | undefined = $state();
	let name_wert = $state('');
	let id_wert = $state('');
	let platine_wert = $state('');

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

	/** „verbunden, Akku 82 %, Testboard 1.0.1“ – nur, was die Waage gemeldet hat. */
	function zustand(w: PageData['waagen'][number]) {
		if (!w.gekoppelt) return 'nicht gekoppelt';
		const teile = [w.verbunden ? 'verbunden' : gesehen(w.zuletztGesehen)];
		if (w.akku !== null) teile.push(w.laedt ? `Akku ${w.akku} %, lädt` : `Akku ${w.akku} %`);
		const geraet = [w.platine, w.fassung].filter(Boolean).join(' ');
		if (geraet) teile.push(geraet);
		return teile.join(', ');
	}

	const mb = (bytes: number) => `${(bytes / 1024 / 1024).toLocaleString('de-DE', { maximumFractionDigits: 1 })} MB`;

	const koppel = $derived(form && 'koppeln' in form ? form.koppeln : null);
	const koppel_name = $derived(data.waagen.find((w) => w.id === koppel?.id)?.name ?? '');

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

	/** Platine und Fassung stehen im Abbild; Styr liest sie beim Hochladen selbst. */
	function datei_gewaehlt() {
		if (!datei?.files?.[0]) return;
		// enhance liest das Formular beim Absenden sofort; danach lässt sich dieselbe Datei wieder wählen.
		form_firmware?.requestSubmit();
		datei.value = '';
	}

	function zurueckziehen_bestaetigt() {
		if (!zurueckziehen) return;
		platine_wert = zurueckziehen.platine;
		zurueckziehen = null;
		void tick().then(() => form_zurueckziehen?.requestSubmit());
	}
</script>

{#if koppel}
	<section>
		<h2>„{koppel_name}“ koppeln</h2>
		<div class="karte">
			<p class="code">{koppel.code}</p>
			{#if data.fingerabdruck}
				<div class="abdruck">
					<span class="klein">Fingerabdruck</span>
					<p>{#each data.fingerabdruck as zeile}<span>{zeile}</span>{/each}</p>
				</div>
			{/if}
		</div>
		<p class="fussnote">
			Gilt einmal und bis {uhrzeit.format(new Date(koppel.bis))} Uhr. An der Waage unter Einstellungen › Styr
			die Adresse eingeben, {data.fingerabdruck ? 'den Fingerabdruck vergleichen, ' : ''}dann diesen Code.
			War schon ein Gerät als „{koppel_name}“ gekoppelt, ist es danach draußen.
		</p>
	</section>
{/if}

<section>
	<h2>Waagen</h2>
	<div class="karte">
		{#each data.waagen as w (w.id)}
			<div class="zeile">
				<span class="spalte">
					<span>{w.name}</span>
					<span class="klein">{zustand(w)}</span>
				</span>
				<span class="knoepfe">
					<button type="button" class="textknopf akzent" onclick={() => koppeln(w.id)}>
						{w.gekoppelt ? 'Neu koppeln' : 'Koppeln'}
					</button>
					<button type="button" class="textknopf rot" onclick={() => (entfernen = { id: w.id, name: w.name })}>
						Entfernen
					</button>
				</span>
			</div>
		{/each}
		<button type="button" class="zeile akzent knopfzeile" onclick={() => (namensdialog = true)}>Neue Waage …</button>
	</div>
	{#if form && 'fehler' in form && form.fehler}
		<p class="fussnote fehler" role="alert">{form.fehler}</p>
	{:else}
		<p class="fussnote">
			Die Waage zeigt beim Kochen den Schritt und was abzuwiegen ist, und wiegt auf Wunsch eine Vorratszeile in g
			oder kg. Gebucht wird nur, was jemand am Telefon oder am Knopf der Waage bestätigt.
		</p>
	{/if}
</section>

<section>
	<h2>Firmware</h2>
	<div class="karte">
		{#each data.firmware as f (f.platine)}
			<div class="zeile">
				<span class="spalte">
					<span>{f.name} {f.fassung}</span>
					<span class="klein">{mb(f.groesse)}, hochgeladen am {datum.format(new Date(f.hochgeladenAm))}</span>
				</span>
				<span class="knoepfe">
					<button
						type="button"
						class="textknopf rot"
						onclick={() => (zurueckziehen = { platine: f.platine, name: f.name, fassung: f.fassung })}
					>
						Zurückziehen
					</button>
				</span>
			</div>
		{/each}
		<button type="button" class="zeile akzent knopfzeile" onclick={() => datei?.click()}>Firmware hochladen …</button>
	</div>
	{#if form && 'firmware_fehler' in form && form.firmware_fehler}
		<p class="fussnote fehler" role="alert">{form.firmware_fehler}</p>
	{:else if form && 'firmware' in form && form.firmware}
		<p class="fussnote" role="status">{form.firmware.platine} {form.firmware.fassung} liegt bereit.</p>
	{:else}
		<p class="fussnote">
			Je Platine eine Fassung; welche, steht im Abbild. Die Waagen holen sie sich selbst, wenn niemand kocht, die
			Platte leer ist und der Akku reicht.
		</p>
	{/if}
</section>

<form method="POST" action={pfad('/einstellungen/waagen?/anlegen')} use:enhance={aktion} bind:this={form_anlegen} hidden>
	<input type="hidden" name="name" value={name_wert} />
</form>
<form method="POST" action={pfad('/einstellungen/waagen?/koppeln')} use:enhance={aktion} bind:this={form_koppeln} hidden>
	<input type="hidden" name="id" value={id_wert} />
</form>
<form method="POST" action={pfad('/einstellungen/waagen?/entfernen')} use:enhance={aktion} bind:this={form_entfernen} hidden>
	<input type="hidden" name="id" value={id_wert} />
</form>
<form
	method="POST"
	action={pfad('/einstellungen/waagen?/firmware')}
	enctype="multipart/form-data"
	use:enhance={aktion_firmware}
	bind:this={form_firmware}
	hidden
>
	<input type="file" name="datei" accept=".bin,application/octet-stream" bind:this={datei} onchange={datei_gewaehlt} />
</form>
<form
	method="POST"
	action={pfad('/einstellungen/waagen?/zurueckziehen')}
	use:enhance={aktion_firmware}
	bind:this={form_zurueckziehen}
	hidden
>
	<input type="hidden" name="platine" value={platine_wert} />
</form>

<Eingabedialog
	offen={namensdialog}
	titel="Neue Waage"
	text="Wie heißt sie? Der Name steht an der Waage und hier in der Liste."
	wert="Küche"
	platzhalter="Küche"
	aktion="Anlegen"
	onsichern={anlegen}
	onschliessen={() => (namensdialog = false)}
/>


<Aktionsblatt
	offen={entfernen !== null}
	nachricht={`„${entfernen?.name ?? ''}“ ist sofort nicht mehr gekoppelt und wiegt nur noch für sich.`}
	aktionen={[{ text: 'Waage entfernen', zerstoerend: true, tun: entfernen_bestaetigt }]}
	onabbrechen={() => (entfernen = null)}
/>

<Aktionsblatt
	offen={zurueckziehen !== null}
	nachricht={`„${zurueckziehen?.name ?? ''} ${zurueckziehen?.fassung ?? ''}“ liegt danach nicht mehr bereit. Waagen, die sie schon haben, behalten sie.`}
	aktionen={[{ text: 'Fassung zurückziehen', zerstoerend: true, tun: zurueckziehen_bestaetigt }]}
	onabbrechen={() => (zurueckziehen = null)}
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
	.zeile {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-4);
		min-height: var(--treffflaeche);
		padding: var(--raum-2) var(--raum-4);
		font-size: var(--koerper);
		color: var(--text);
	}
	.zeile + .zeile {
		border-top: 0.5px solid var(--linie);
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
		color: var(--signal-leer);
	}
	.textknopf {
		background: none;
		border: none;
		font: inherit;
		font-size: var(--unterzeile);
		cursor: pointer;
		min-height: var(--treffflaeche-eng);
		padding: 0 var(--raum-1);
	}
	.code {
		margin: 0;
		padding: var(--raum-4);
		text-align: center;
		font-family: ui-monospace, monospace;
		font-size: var(--titel-2);
		letter-spacing: 0.08em;
		color: var(--text);
		user-select: all;
		-webkit-user-select: all;
	}
	.abdruck {
		border-top: 0.5px solid var(--linie);
		padding: var(--raum-3) var(--raum-4);
		text-align: center;
	}
	.abdruck p {
		margin: var(--raum-1) 0 0;
		font-family: ui-monospace, monospace;
		font-size: var(--unterzeile);
		line-height: 1.5;
		color: var(--text);
		user-select: all;
		-webkit-user-select: all;
	}
	.abdruck p span {
		display: block;
	}
	.fussnote {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: var(--raum-2) var(--raum-4) 0;
	}
	.fehler {
		color: var(--signal-leer);
	}
</style>
