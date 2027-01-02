<script lang="ts">
	import { statusmeldung } from '#lib/statusmeldung';
	import { onMount } from 'svelte';
	import { enhance } from '$app/forms';
	import Schalter from '#lib/components/Schalter.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { einstellungs_aktion, neu_laden_holen, rahmen_holen } from '#lib/einstellungen';
	import { pfad } from '#lib/pfad';
	import { abmelden, als_app_installiert, anmelden, ohne_https, probe_senden, zustand_lesen, type Zustand } from '#lib/push';
	import type { PageData } from './$types';

	/**
	 * Mitteilungen (2026-12-04, Paket C, Entwurf in
	 * Torterei-Erfahrungen vom 2026-12-04). Oben, was gemeldet
	 * wird (je Person), darunter dieses Gerät (je Gerät), unten der Kalender.
	 *
	 * Als Seite (+page.svelte) und im Einstellungsblatt (2026-12-04).
	 */
	let { data }: { data: PageData } = $props();

	const rahmen = rahmen_holen();
	const neu_laden = neu_laden_holen();
	/* Scheitert das Speichern, baut sich der Schalter aus dem Stand des
	   Servers neu auf (styr-intern #37). */
	let schalter_neu = $state(0);
	const aktion_schalter = einstellungs_aktion('der Schalter', () => schalter_neu++);
	const aktion_uhrzeit = einstellungs_aktion('die Uhrzeit');

	/** Im Blatt öffnet der Verweis das Kalender-Abo dort, statt die Seite zu wechseln. */
	function zum_kalender(e: MouseEvent) {
		if (!rahmen || e.metaKey || e.ctrlKey || e.shiftKey) return;
		e.preventDefault();
		rahmen.oeffnen('/einstellungen/kalender');
	}

	let zustand = $state<Zustand | 'laedt'>('laedt');
	let laeuft = $state(false);
	let meldung: string | null = $state(null);
	let fehler: string | null = $state(null);
	const bekannt = $derived(data.geraete.map((g) => g.endpunkt));
	const installiert = $derived(zustand === 'unmoeglich' ? als_app_installiert() : true);

	onMount(async () => {
		zustand = await zustand_lesen(data.push_eingerichtet, bekannt);
	});

	async function umschalten() {
		if (!data.push_schluessel) return;
		laeuft = true;
		fehler = null;
		meldung = null;
		try {
			zustand = zustand === 'an' ? await abmelden() : await anmelden(data.push_schluessel, bekannt);
			await neu_laden();
		} catch (e) {
			fehler = e instanceof Error ? e.message : 'Das hat nicht geklappt.';
		} finally {
			laeuft = false;
		}
	}

	async function probe() {
		laeuft = true;
		fehler = null;
		meldung = null;
		try {
			const n = await probe_senden();
			meldung = n === 0 ? 'Kein Gerät hat die Mitteilung angenommen.' : `An ${n} ${n === 1 ? 'Gerät' : 'Geräte'} geschickt.`;
			await neu_laden();
		} catch (e) {
			fehler = e instanceof Error ? e.message : 'Der Versand hat nicht geklappt.';
		} finally {
			laeuft = false;
		}
	}

	/* Ein Schalter schickt sein Formular sofort ab, wie in den iOS-Einstellungen. */
	let formulare: Record<string, HTMLFormElement | undefined> = $state({});
	function geschaltet(welcher: string, e: Event) {
		const f = formulare[welcher];
		if (!f) return;
		(f.elements.namedItem('an') as HTMLInputElement).value = (e.target as HTMLInputElement).checked ? 'an' : 'aus';
		f.requestSubmit();
	}
	let uhrzeit_form: HTMLFormElement | undefined = $state();

	const format = new Intl.DateTimeFormat('de-DE', { day: 'numeric', month: 'numeric', hour: '2-digit', minute: '2-digit' });
	const wann = (iso: string | null) => (iso ? `zuletzt ${format.format(new Date(iso))}` : 'noch nichts bekommen');
	const zeiten = $derived(data.zeiten.includes(data.melden.um) ? data.zeiten : [...data.zeiten, data.melden.um].sort());

	const schalter = $derived([
		{ welcher: 'morgens', text: 'Morgens, was es heute gibt', an: data.melden.morgens },
		{ welcher: 'timer', text: 'Wenn beim Kochen ein Timer um ist', an: data.melden.timer }
	]);
</script>

	<section>
		<div class="karte">
			{#each schalter as s (s.welcher)}
				<form method="POST" action={pfad('/einstellungen/mitteilungen?/schalten')} use:enhance={aktion_schalter} bind:this={formulare[s.welcher]}>
					<input type="hidden" name="welcher" value={s.welcher} />
					<input type="hidden" name="an" value={s.an ? 'an' : 'aus'} />
					<div style="display: contents" onchange={(e) => geschaltet(s.welcher, e)}>
						{#key schalter_neu}<Schalter text={s.text} checked={s.an} />{/key}
					</div>
				</form>
				{#if s.welcher === 'morgens' && data.melden.morgens}
					<form method="POST" action={pfad('/einstellungen/mitteilungen?/uhrzeit')} use:enhance={aktion_uhrzeit} bind:this={uhrzeit_form}>
						<label class="zeile">
							<span class="eingerueckt">Uhrzeit</span>
							<!-- Kapsel statt Zeitrad: Das iOS-Zeitrad ignoriert `step`,
							     eine Auswahl in Viertelstunden geht nur so (Torterei). -->
							<span class="kapsel">
								<span>{data.melden.um}</span>
								<select name="um" value={data.melden.um} onchange={() => uhrzeit_form?.requestSubmit()} aria-label="Uhrzeit der Morgenmitteilung">
									{#each zeiten as z (z)}<option value={z}>{z} Uhr</option>{/each}
								</select>
							</span>
						</label>
					</form>
				{/if}
			{/each}
		</div>
		<p class="fussnote">
			Morgens kommt höchstens eine Mitteilung, und nur, wenn heute ein Essen geplant ist: was es gibt und was dafür
			noch fehlt. Der Timer meldet sich nur bei dir, wenn du selbst mitkochst, auch bei gesperrtem iPhone. Beides gilt
			auf allen deinen Geräten.
		</p>
	</section>

	<section>
		<h2>Dieses Gerät</h2>
		{#if zustand === 'unmoeglich' && ohne_https()}
			<p class="fussnote hinweis">Mitteilungen lässt der Browser nur unter einer Adresse mit https zu. Gerade ist Styr über http geöffnet.</p>
		{:else if zustand === 'unmoeglich' && !installiert}
			<p class="fussnote hinweis">
				Auf dem iPhone gibt es Mitteilungen nur in der installierten Fassung: im
				Teilen-Menü „Zum Home-Bildschirm“, dann Styr von dort öffnen und hier einschalten.
			</p>
		{:else if zustand === 'unmoeglich'}
			<p class="fussnote hinweis">Dieser Browser kann keine Mitteilungen empfangen.</p>
		{:else if zustand === 'nicht_eingerichtet'}
			<p class="fussnote hinweis">Auf dem Server fehlen die VAPID-Schlüssel. Ohne sie läuft Styr weiter, nur eben still.</p>
		{:else}
			<div class="karte">
				<div class="zeile">
					<span>Mitteilungen hier</span>
					{#if zustand === 'laedt'}
						<span class="wert gedaempft">…</span>
					{:else if zustand === 'verweigert'}
						<span class="wert gedaempft">Abgelehnt</span>
					{:else}
						<button type="button" class="textknopf treffziel" disabled={laeuft} onclick={umschalten}>
							{zustand === 'an' ? 'Ausschalten' : 'Einschalten'}
						</button>
					{/if}
				</div>
				{#if zustand === 'an'}
					<button type="button" class="zeile knopfzeile" disabled={laeuft} onclick={probe}>Probemitteilung senden</button>
				{/if}
				{#each data.geraete as g (g.id)}
					<div class="zeile">
						<span class="gedaempft">{g.geraetename ?? 'Gerät'}</span>
						<span class="wert gedaempft">{wann(g.zuletztBenutztAm)}</span>
					</div>
				{/each}
			</div>
			{#if zustand === 'verweigert'}
				<p class="fussnote">Abgelehnt lässt sich nur in den Einstellungen des Geräts zurücknehmen, nicht von hier aus.</p>
			{/if}
			{#if fehler}<p class="fussnote fehler" role="alert">{fehler}</p>{/if}
			{#if meldung}<p class="fussnote" use:statusmeldung>{meldung}</p>{/if}
		{/if}
	</section>

	<section>
		<h2>Kalender</h2>
		<div class="karte">
			<a class="zeile verweis" href={pfad('/einstellungen/kalender')} onclick={zum_kalender}>
				<span>Kalender-Abo</span>
				<span class="wert gedaempft">{data.abo ? 'An' : 'Aus'} <Symbol name="winkel-rechts" groesse="0.95em" /></span>
			</a>
		</div>
		<p class="fussnote">Der Essensplan im Kalender von iPhone und iPad. Eine Adresse für den ganzen Haushalt.</p>
	</section>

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

	.eingerueckt {
		color: var(--text-zweit);
	}

	.knopfzeile {
		width: 100%;
		background: none;
		border: none;
		color: var(--akzent);
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.knopfzeile:disabled {
		color: var(--text-dritt);
	}

	.verweis {
		text-decoration: none;
		-webkit-tap-highlight-color: transparent;
	}

	.verweis:active,
	.knopfzeile:active:not(:disabled) {
		background: var(--flaeche-gedrueckt);
	}

	.wert {
		text-align: right;
	}

	.gedaempft {
		color: var(--text-zweit);
	}

	.textknopf {
		background: none;
		border: none;
		color: var(--akzent);
		font-size: var(--koerper);
		cursor: pointer;
		padding: 0;
	}

	.textknopf:disabled {
		color: var(--text-dritt);
	}

	/* Die Uhrzeit als Kapsel wie in den iOS-Einstellungen; das <select>
	   liegt unsichtbar darüber und öffnet die Auswahl des Systems. */
	.kapsel {
		position: relative;
		display: inline-flex;
		align-items: center;
		min-height: 34px;
		padding: 0 var(--raum-3);
		border-radius: var(--radius-rund);
		background: var(--flaeche-gedrueckt);
		font-variant-numeric: tabular-nums;
	}

	.kapsel select {
		position: absolute;
		inset: 0;
		opacity: 0;
		width: 100%;
		cursor: pointer;
	}

	.fussnote {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: var(--raum-2) var(--raum-4) 0;
	}

	.hinweis {
		padding-top: 0;
	}

	.fehler {
		color: var(--schwere-kritisch);
	}
</style>
