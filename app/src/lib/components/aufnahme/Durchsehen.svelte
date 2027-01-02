<script lang="ts">
	import { statusmeldung } from '#lib/statusmeldung';
	/**
	 * Nach dem Kochen: was gemessen wurde und was Styr daraus gemacht hat.
	 * Ein Tipp auf eine Zeile wechselt zwischen beidem. Danach Name und
	 * Portionen. Beim Nachkochen stattdessen, was anders war als im
	 * Rezept, und ein Tipp nimmt eine Abweichung heraus. Das steht erst da,
	 * wenn der Server alles hat, was beim Kochen geschah.
	 */
	import type { Aufnahmeleitung } from '#lib/aufnahme.svelte';
	import { pruefliste, titel_vorschlag, type Messzeile } from '#lib/aufnahme';
	import { HOECHSTENS } from '#lib/rezept_dokument';
	import { dauer_text } from '#lib/schritt_details';
	import { uhr } from '#lib/uhr';
	import { fragliches_in_worten } from '#lib/fraglich';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import type { Hinweise } from '#lib/ki_hinweise.svelte';
	import type { Lesewege } from '#lib/rezept_leitung';
	import { glaettbar } from '#lib/saetze_glaetten';
	import GlaettenBlatt from '../editor/GlaettenBlatt.svelte';
	import Symbol from '../Symbol.svelte';

	let {
		leitung,
		titel,
		wege,
		hinweise,
		lesen,
		benennen = $bindable(),
		onzutat,
		onschritt
	}: {
		leitung: Aufnahmeleitung;
		titel: string;
		wege: Lesewege;
		hinweise: Hinweise;
		/** Eingerichtet? Sonst gibt es kein „Sätze glätten“ (docs/ki.md). */
		lesen: boolean;
		/** Zweite Seite: Name und Portionen. */
		benennen: boolean;
		onzutat: (id: string) => void;
		onschritt: (id: string) => void;
	} = $props();

	const d = $derived(leitung.dokument);
	const nachkochen = $derived(leitung.lage.art === 'nachkochen');
	let sendet = $state(false);
	async function schluss(was: Record<string, unknown>) {
		sendet = true;
		sendet = await leitung.abschliessen(was);
	}

	/* --- Neues Rezept --------------------------------------------------- */
	const schritte = $derived(pruefliste(d));
	const zeilen = $derived(schritte.flatMap((s) => s.zeilen).filter((z) => z.genau !== null && z.genau !== z.rund));
	const gemischt = $derived(zeilen.some((z) => !z.gerundet));
	const genau = (z: Messzeile) => (z.art === 'zeit' ? uhr(z.genau) : `${z.genau.toLocaleString('de-DE')} g`);
	const rund = (z: Messzeile) => (z.art === 'zeit' ? dauer_text(z.rund) : `${z.rund.toLocaleString('de-DE')} g`);

	// svelte-ignore state_referenced_locally
	let name = $state(leitung.dokument.titel);
	// svelte-ignore state_referenced_locally
	let portionen = $state(leitung.dokument.portionen);
	const vorschlag = $derived(titel_vorschlag(d));
	function weiter(runden: boolean | null) {
		if (runden !== null) leitung.tun({ art: 'runden', runden });
		// Vielleicht hat der Entwurf inzwischen im Editor einen Namen bekommen.
		name ||= d.titel;
		benennen = true;
	}

	/** Auf Fragliches weist „Fertig“ einmal hin, wie im Editor, dann gilt es. */
	let nachgesehen = false;
	function fertig() {
		const offen = nachgesehen ? [] : fragliches_in_worten(d);
		nachgesehen = true;
		if (offen.length === 0) return void schluss({ art: 'fertig', titel: name.trim() || vorschlag, portionen });
		const was = offen.length > 3 ? `${offen.slice(0, 2).join(', ')} und ${offen.length - 2} mehr` : offen.join(', ');
		hinweis_zeigen({ text: `Schlecht zu lesen war: ${was}. Stimmt alles, tippe noch einmal auf „Fertig“.` }, 7000);
	}

	/* --- Sätze glätten --------------------------------------------------- */
	let glaetten = $state(false);
	/** Was in diesem Blatt übernommen wurde. Rückgängig gibt es dafür einmal, wenn es zu ist: Davor läge der Hinweis darunter. */
	let geglaettet: { schritt: string; alt: string; neu: string }[] = [];
	function glaetten_zu() {
		glaetten = false;
		const saetze = geglaettet.map((x) => ({ schritt: x.schritt, alt: x.neu, neu: x.alt }));
		geglaettet = [];
		if (saetze.length > 0)
			hinweis_zeigen({ text: saetze.length === 1 ? 'Satz geglättet' : `${saetze.length} Sätze geglättet`, rueckgaengig: () => void leitung.tun({ art: 'saetze', saetze }) });
	}

	/* --- Nachgekocht ---------------------------------------------------- */
	const vergleich = $derived(leitung.vergleich);
	// Während noch etwas unterwegs ist, bleibt der letzte stehen. Wählen lässt sich dann nichts.
	let zuletzt = $state.raw<typeof vergleich>(null);
	$effect(() => {
		if (vergleich) zuletzt = vergleich;
	});
	const zu_sehen = $derived(vergleich ?? zuletzt);
	const anders = $derived(zu_sehen?.abweichungen ?? []);
	let ohne = $state<string[]>([]);
	const gewaehlt = $derived(anders.filter((x) => !ohne.includes(x.id)));
	const nach_schritt = $derived([...Map.groupBy(anders, (x) => x.schritt)]);
	const WEG = 'nicht dabei';
</script>

<div class="durchsehen">
	{#if nachkochen}
		<div class="liste">
			<h1>{titel}</h1>
			{#each nach_schritt as [schritt, xe] (schritt)}
				<h2>{schritt}</h2>
				{#each xe as x (x.id)}
					{@const an = !ohne.includes(x.id)}
					<button type="button" class="auf-zeile" class:lang={(x.alt + x.neu).length > 18} aria-pressed={an} onclick={() => (ohne = an ? [...ohne, x.id] : ohne.filter((o) => o !== x.id))}>
						<span>{x.name}</span>
						{#if x.alt || !an}<span class={an ? 'auf-alt durch' : 'auf-wert'}>{x.alt || WEG}</span>{/if}
						<span class={an ? 'auf-wert' : 'auf-alt durch'}>{x.neu || WEG}</span>
					</button>
				{/each}
			{:else}
				{#if zu_sehen}
					<p class="nichts">Genau wie im Rezept.</p>
				{:else}
					<p class="nichts wartet" use:statusmeldung>{leitung.verbindung === 'ohne_netz' ? 'Was anders war, steht hier, sobald die Verbindung wieder da ist.' : 'Wird verglichen …'}</p>
				{/if}
			{/each}
		</div>
		<div class="fuss">
			{#if anders.length === 0}
				<button type="button" class="auf-voll" disabled={sendet || !vergleich} onclick={() => schluss({ art: 'verwerfen', nur_gleich: true })}>Fertig</button>
			{:else}
				<button type="button" class="auf-text" disabled={sendet || !vergleich} onclick={() => schluss({ art: 'fertig' })}>Als Variante</button>
				<button type="button" class="auf-voll" disabled={sendet || !vergleich || gewaehlt.length === 0} onclick={() => schluss({ art: 'uebernehmen', mit: gewaehlt.map((x) => x.id), stand: vergleich?.stand })}>Übernehmen</button>
			{/if}
		</div>
	{:else if benennen}
		<form
			class="name"
			onsubmit={(e) => {
				e.preventDefault();
				fertig();
			}}
		>
			<div class="liste">
				<!-- svelte-ignore a11y_autofocus -->
				<input class="auf-gross" bind:value={name} placeholder={vorschlag} aria-label="Name" maxlength={HOECHSTENS.titel} autocomplete="off" enterkeyhint="done" autofocus />
				<div class="auf-zeile portionen">
					<span>{portionen === 1 ? 'Portion' : 'Portionen'}</span>
					<button type="button" class="auf-text" aria-label="Weniger Portionen" disabled={portionen <= 1} onclick={() => portionen--}><Symbol name="minus" groesse="1.4em" /></button>
					<output class="auf-wert">{portionen}</output>
					<button type="button" class="auf-text" aria-label="Mehr Portionen" disabled={portionen >= 99} onclick={() => portionen++}><Symbol name="plus" groesse="1.4em" /></button>
				</div>
				{#if lesen && glaettbar(d).length > 0}<button type="button" class="auf-text" onclick={() => (glaetten = true)}>Sätze glätten</button>{/if}
			</div>
			<div class="fuss"><button type="submit" class="auf-voll" disabled={sendet}>Fertig</button></div>
		</form>
	{:else}
		<div class="liste">
			<h1>Aufnahme</h1>
			{#each schritte as s (s.schritt)}
				<h2><button type="button" onclick={() => onschritt(s.schritt)}>{s.titel}</button></h2>
				{#each s.zeilen as z (z.id + z.art)}
					{#if z.genau === null || z.genau === z.rund}
						<button type="button" class="auf-zeile" onclick={() => (z.art === 'zeit' ? onschritt(z.id) : onzutat(z.id))}><span>{z.name}</span><span class="auf-wert">{z.genau === null ? z.wert : rund(z)}</span></button>
					{:else}
						<button type="button" class="auf-zeile" aria-pressed={z.gerundet} onclick={() => leitung.tun({ art: 'runden', runden: !z.gerundet, eintrag: z.id })}>
							<span>{z.name}</span>
							<span class="auf-alt durch">{z.gerundet ? genau(z) : rund(z)}</span>
							<span class="auf-wert">{z.gerundet ? rund(z) : genau(z)}</span>
						</button>
					{/if}
				{/each}
			{/each}
		</div>
		<div class="fuss">
			{#if zeilen.length > 0}<button type="button" class="auf-text" onclick={() => weiter(false)}>Genau lassen</button>{/if}
			<button type="button" class="auf-voll" onclick={() => weiter(zeilen.length === 0 || gemischt ? null : true)}>{zeilen.length === 0 || gemischt ? 'Weiter' : 'Alles runden'}</button>
		</div>
	{/if}
</div>
{#if lesen}
	<GlaettenBlatt
		dokument={d}
		{wege}
		offen={glaetten}
		hinweis={hinweise.muss('lesen') ? hinweise.lesen_satz('Die Sätze') : null}
		warum={(a) => (a.art === 'netz' ? 'Keine Verbindung. Später noch einmal versuchen.' : a.art === 'abgemeldet' ? 'Du bist nicht mehr angemeldet.' : a.art === 'fehlt' ? 'Dieses Rezept gibt es nicht mehr.' : a.fehler)}
		ongesehen={() => hinweise.gesagt('lesen')}
		onnehmen={(v) => {
			const saetze = v.map((x) => ({ schritt: x.id, alt: x.alt, neu: x.neu }));
			if (leitung.tun({ art: 'saetze', saetze })) geglaettet.push(...saetze);
		}}
		onschliessen={glaetten_zu}
	/>
{/if}

<style>
	.durchsehen,
	.name {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
		width: 100%;
		max-width: 46rem;
		margin-inline: auto;
	}

	.liste {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding-bottom: var(--raum-5);
		mask-image: linear-gradient(to top, transparent, #000 var(--raum-5));
	}

	h1 {
		margin: var(--raum-2) 0 var(--raum-3);
		font-size: 2.1rem;
		font-weight: 700;
		line-height: 1.15;
		letter-spacing: -0.01em;
	}

	h2 {
		margin: var(--raum-5) 0 var(--raum-2);
		font-size: 1.3rem;
		font-weight: 650;
		line-height: 1.3;
	}

	h2 button {
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
	}

	.nichts {
		font-size: 1.35rem;
	}

	/* Ein Satz oder ein langer Name passt nicht daneben. */
	.lang {
		flex-direction: column;
		align-items: flex-start;
		gap: var(--raum-1);
		overflow-wrap: anywhere;
	}

	/* Meist ist der Vergleich sofort da. */
	.wartet {
		animation: zeigen 0s 0.6s both;
	}

	@keyframes zeigen {
		from {
			visibility: hidden;
		}
	}

	.fuss {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-4);
		padding: var(--raum-3) 0 calc(var(--raum-5) + env(safe-area-inset-bottom));
	}

	.fuss .auf-voll:only-child {
		flex: 1;
	}

	.portionen {
		align-items: center;
		margin-top: var(--raum-4);
		padding: 4px 0;
		border: none;
	}

	.portionen .auf-text {
		display: grid;
		place-items: center;
		width: 52px;
	}

	.portionen output {
		min-width: 2ch;
		text-align: center;
		font-size: 1.5rem;
	}
</style>
