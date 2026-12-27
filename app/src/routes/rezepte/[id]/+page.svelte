<script lang="ts">
	import { enhance } from '$app/forms';
	import { menge_zeigen, zahl_zeigen } from '#lib/menge';
	import Seite from '#lib/components/Seite.svelte';
	import Seitenkopf from '#lib/components/Seitenkopf.svelte';
	import ZurueckLeiste from '#lib/components/ZurueckLeiste.svelte';
	import Blatt from '#lib/components/Blatt.svelte';
	import Aktionsblatt from '#lib/components/Aktionsblatt.svelte';
	import Schalter from '#lib/components/Schalter.svelte';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { NEU, mit_anzeige, netz_sicher, uebernehmen } from '#lib/netz';
	import { kurzdatum, tag_verschieben } from '#lib/termine';
	import Symbol from '#lib/components/Symbol.svelte';
	import { pfad } from '#lib/pfad';
	import { quelle_kurz } from '#lib/rezept_lesen';
	import Kochmodus from '#lib/components/Kochmodus.svelte';
	import VerbrauchBlatt from '#lib/components/VerbrauchBlatt.svelte';
	import { page } from '$app/state';
	import { onMount } from 'svelte';
	import { goto, replaceState, afterNavigate } from '$app/navigation';
	import { live_verbinden } from '#lib/live';
	import { anleitung_schreiben } from '#lib/anleitung';
	import { schritt_anzeige } from '#lib/kochseiten';
	import { dauer_text, zutat_marke } from '#lib/schritt_details';
	import { zeitplan } from '#lib/zeitplan';
	import NachZutat from '#lib/components/NachZutat.svelte';
	import Portionenzahl from '#lib/components/editor/Portionenzahl.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const bildadresse = $derived(pfad(`/rezepte/${data.rezept.id}/bild`));
	const bearbeiten = $derived(pfad(`/rezepte/${data.rezept.id}/bearbeiten`));

	/* --- Tage ------------------------------------------------------ */
	const kurztag_format = new Intl.DateTimeFormat('de-DE', { weekday: 'short', timeZone: 'UTC' });
	const kurztag = (tag: string) => kurztag_format.format(new Date(`${tag}T00:00:00Z`)).replace('.', '');
	/** "Di, 25.11." wie in der Torterei. */
	const tag_kurz = (tag: string) => `${kurztag(tag)}, ${kurzdatum(tag)}`;

	/** Wie lange es dauert: aus den Schritten, sobald einer eine Zeit hat, sonst wie es dasteht. */
	const dauer = $derived.by(() => {
		if (!data.schritte.some((s) => s.dauer_s !== null)) return data.rezept.dauerMinuten ? dauer_text(data.rezept.dauerMinuten * 60) : null;
		const plan = zeitplan(data.schritte);
		const etwa = plan.zeilen.some((z) => z.geschaetzt);
		return `${etwa ? 'etwa ' : ''}${dauer_text(etwa ? Math.ceil(plan.gesamt_s / 300) * 300 : plan.gesamt_s)}`;
	});
	const unterzeile = $derived(
		[
			dauer,
			data.demnaechst ? `geplant am ${tag_kurz(data.demnaechst)}` : null,
			data.zuletzt ? `zuletzt am ${tag_kurz(data.zuletzt)}` : null
		]
			.filter(Boolean)
			.join(', ')
	);

	/* --- Portionen (2026-12-23) -------------------------------------- *
	 * Die gewählte Zahl steht in der Adresse: Der Server rechnet Mengen,
	 * Fehlendes und den Kochmodus damit, und ein Neuladen behält sie. Das
	 * Rezept ändert sie nicht.                                           */
	let gewaehlt = $state<number | null>(null);
	let portionen_uhr: ReturnType<typeof setTimeout> | undefined;
	const portionen = $derived(gewaehlt ?? data.portionen);
	const portionen_text = $derived(`${zahl_zeigen(Math.round(portionen * 10) / 10)} ${portionen === 1 ? 'Portion' : 'Portionen'}`);
	function portionen_waehlen(n: number) {
		gewaehlt = n;
		clearTimeout(portionen_uhr);
		// Mehrere Tipps hintereinander sind eine Anfrage.
		portionen_uhr = setTimeout(async () => {
			const url = new URL(page.url.href);
			url.searchParams.set('portionen', String(n));
			await goto(url, { replace: true, reset: false });
			if (gewaehlt === n) gewaehlt = null;
		}, 180);
	}
	let nach_zutat = $state(false);
	const umrechenbar = $derived(data.zutaten.some((z) => z.menge !== null && z.skaliert));

	/* Kochmodus (2026-12-04): ganzer Bildschirm, ein Schritt nach dem
	   anderen, das Display bleibt an. lib/components/Kochmodus.svelte. */
	let kochen = $state(false);
	/** Wann der Kochmodus hier zuletzt aufging. */
	let kocht_seit = 0;
	$effect(() => {
		if (kochen) kocht_seit = Date.now();
	});
	/** Der dritte Knopf: „Einkaufen“, oder was stattdessen gilt. */
	const einkauf = $derived(
		data.einkaufsstand === 'da'
			? { text: 'Alles da', fertig: true, vorlesen: 'Alles da, nichts einzukaufen' }
			: data.einkaufsstand === 'liste'
				? { text: 'Auf Liste', fertig: true, vorlesen: 'Was fehlt, steht schon auf der Einkaufsliste' }
				: { text: 'Einkaufen', fertig: false, vorlesen: 'Einkaufen – es fehlt nichts Bekanntes' }
	);
	const kochbar = $derived(data.zutaten.length > 0 || data.schritte.length > 0);

	/* Frisch aus dem Netz übernommen (2026-12-04): einmal sagen, woher,
	   und dass die Zutaten einen Blick wert sind – Webseiten schreiben
	   sie sehr verschieden. Danach den Parameter aus der Adresse nehmen,
	   sonst käme der Hinweis beim Zurückblättern wieder. */
	$effect(() => {
		if (page.url.searchParams.get('neu') !== 'import' || !data.rezept.quelle) return;
		hinweis_zeigen({
			text: `Von ${quelle_kurz(data.rezept.quelle)} übernommen – Zutaten kurz durchsehen.`
		}, 5000);
		const url = new URL(page.url.href);
		url.searchParams.delete('neu');
		replaceState(url, page.state);
	});

	/* --- Auf den Plan (Paket B, 2026-12-04) ------------------------- *
	 * Ein Blatt statt eines Sprungs in den Essensplan: Der Tag ist meist
	 * diese oder nächste Woche, also stehen die vierzehn Tage als Chips
	 * da; alles Spätere über "Danach". Verworfen wird erst nach
	 * Rückfrage (sheets.md: "If people have unsaved changes …").       */
	let plan_offen = $state(false);
	let plan_tag = $state<string | null>(null);
	let plan_liste = $state(true);
	let plan_fehler: string | null = $state(null);
	let plan_sendet = $state(false);
	/** „Änderungen verwerfen?“ am offenen Planblatt. */
	let frage = $state(false);

	const wochen = $derived([
		{ name: 'Diese Woche', tage: Array.from({ length: 7 }, (_, i) => tag_verschieben(data.montag, i)) },
		{ name: 'Nächste Woche', tage: Array.from({ length: 7 }, (_, i) => tag_verschieben(data.montag, 7 + i)) }
	]);
	const danach_ab = $derived(tag_verschieben(data.montag, 14));
	const belegt = $derived(new Set(data.belegt));
	const plan_danach = $derived(plan_tag !== null && plan_tag >= danach_ab ? plan_tag : '');

	function plan_oeffnen() {
		plan_tag = null;
		plan_liste = data.fehlt.length > 0;
		plan_fehler = null;
		plan_offen = true;
	}

	function plan_schliessen() {
		if (plan_tag !== null) frage = true;
		else plan_offen = false;
	}

	/* „Was ist verbraucht?“ nach dem Kochen (2026-12-14). Wer über die
	   Kachel unter Heute kam, ist danach wieder dort. */
	let verbrauch: VerbrauchBlatt | undefined = $state();
	let von_heute = false;

	/* Ändert jemand das Rezept, während diese Seite im Hintergrund liegt,
	   kocht man sonst danach mit den Mengen von vorhin (2026-12-27). */
	onMount(() => live_verbinden('rezepte'));

	afterNavigate(({ from, to }) => {
		// Kommt nur eine neue Zahl Portionen, bleibt er offen: Vielleicht ging er eben erst auf.
		// Bei einem anderen Rezept geht alles zu: „Ansehen“ unten führt auch über ein offenes
		// Blatt hinweg dorthin, und „Auf den Plan“ plante sonst das falsche.
		if (from?.params?.id !== to?.params?.id) kochen = plan_offen = frage = nach_zutat = false;
		// „Mitkochen“ unter Heute führt gleich in den Kochmodus. Die Adresse
		// danach ohne Zusatz, sonst öffnete ihn auch jedes Neuladen.
		if (page.url.searchParams.has('kochen')) {
			kochen = kochbar;
			const url = new URL(page.url.href);
			url.searchParams.delete('kochen');
			replaceState(url, page.state);
		}
		von_heute = false;
		if (page.url.searchParams.has('verbraucht')) {
			von_heute = from?.route.id === '/heute';
			const url = new URL(page.url.href);
			url.searchParams.delete('verbraucht');
			replaceState(url, page.state);
			void verbrauch?.oeffnen();
		}
	});

	function verwerfen() {
		plan_offen = false;
		frage = false;
	}

	/* --- Einkaufen -------------------------------------------------- */
	let einkaufsformular: HTMLFormElement | undefined = $state();
	let kauft = $state(false);

	/* --- Zubereitung zum Lesen -------------------------------------- */
	/* Zutaten fett im Satz und mit Menge darunter, Zeit und Hitze als
	   Marken (2026-12-06, Entwurf „A“). Regeln in lib/kochseiten.ts. */
	const schritte = $derived(data.schritte.map((s) => ({ ...s, anzeige: schritt_anzeige(s, data.zutaten) })));

	/* --- Schritte abhaken (2026-12-06, Entwurf „C“) --------------- *
	 * Nur wer es in den Einstellungen anschaltet: Dann wird die
	 * Zubereitung zur Zeitleiste, ein Tipp auf die Nummer hakt den
	 * Schritt ab. Gemerkt wird je Rezept im Tab, wie im Kochmodus.     */
	const abhaken = $derived(!!data.benutzer?.schritteAbhaken);
	let erledigt = $state<string[]>([]);
	const erledigt_schluessel = (id: string) => `styr-schritte-${id}`;

	$effect(() => {
		const id = data.rezept.id;
		try {
			const roh = JSON.parse(sessionStorage.getItem(erledigt_schluessel(id)) ?? '[]');
			erledigt = Array.isArray(roh) ? roh.filter((x) => typeof x === 'string') : [];
		} catch {
			erledigt = [];
		}
	});

	function erledigt_merken(neu: string[]) {
		erledigt = neu;
		try {
			if (neu.length > 0) sessionStorage.setItem(erledigt_schluessel(data.rezept.id), JSON.stringify(neu));
			else sessionStorage.removeItem(erledigt_schluessel(data.rezept.id));
		} catch {
			/* privat oder voll – dann eben nicht */
		}
	}

	const schritt_abhaken = (id: string) =>
		erledigt_merken(erledigt.includes(id) ? erledigt.filter((x) => x !== id) : [...erledigt, id]);
	const geschafft = $derived(schritte.filter((s) => erledigt.includes(s.id)).length);

	/* --- Teilen ----------------------------------------------------- *
	 * Als Text, damit es in Nachrichten, Notizen und Mail gleich gut
	 * ankommt; das Bild dazu, wo das System Dateien teilen kann.      */
	function rezept_als_text() {
		const teile = [data.rezept.titel];
		if (data.zutaten.length > 0) {
			teile.push(
				`Zutaten (${portionen_text}):\n` +
					data.zutaten
						.map((z) => {
							const m = menge_zeigen(z.menge, z.einheit);
							return `• ${m ? `${m} ` : ''}${z.bezeichnung}`;
						})
						.join('\n')
			);
		}
		const anleitung = anleitung_schreiben(data.schritte);
		if (anleitung) teile.push(`Zubereitung:\n${anleitung}`);
		return teile.join('\n\n');
	}

	async function teilen() {
		const text = rezept_als_text();
		if (typeof navigator.share === 'function') {
			let files: File[] | undefined;
			if (data.rezept.hatBild) {
				try {
					const antwort = await fetch(bildadresse);
					const datei = new File([await antwort.blob()], `${data.rezept.titel}.jpg`, { type: 'image/jpeg' });
					if (navigator.canShare?.({ files: [datei] })) files = [datei];
				} catch {
					// Ohne Bild geht es auch.
				}
			}
			try {
				await navigator.share({ title: data.rezept.titel, text, ...(files ? { files } : {}) });
			} catch {
				// Abgebrochen: nichts zu tun.
			}
			return;
		}
		try {
			await navigator.clipboard.writeText(text);
			hinweis_zeigen({ text: 'Rezept kopiert' });
		} catch {
			hinweis_zeigen({ text: 'Teilen geht in diesem Browser nicht.' });
		}
	}
</script>

<svelte:head><title>{data.rezept.titel} – Styr</title></svelte:head>

<Seite>
	<ZurueckLeiste zurueck={{ text: 'Rezepte', href: '/rezepte' }}>
		{#snippet rechts()}
			<a class="leistenknopf" href={pfad(`/rezepte/aufnehmen?rezept=${data.rezept.id}`)} aria-label="Beim Kochen aufnehmen" title="Beim Kochen aufnehmen"><Symbol name="aufnehmen" groesse="1.4em" /></a>
			<a class="leistenknopf" href={bearbeiten}>Bearbeiten</a>
		{/snippet}
	</ZurueckLeiste>

	<Seitenkopf titel={data.rezept.titel} {unterzeile} />

	{#if data.rezept.hatBild}
		<img class="titelbild" src={bildadresse} alt="" />
	{/if}

	<!-- Knopfreihe wie unter dem Namen in Kontakte (und bei den
	     Torterei-Kunden): feste Viertel, Symbol über Beschriftung, alle
	     gleich ruhig. Fehlt nichts, sagt der dritte das, statt nur grau
	     zu sein (2026-12-14). -->
	<div class="knopfreihe">
		<button type="button" onclick={() => (kochen = true)} disabled={!kochbar}>
			<Symbol name="kochen" groesse="1.55em" /><span>Kochen</span>
		</button>
		<button type="button" onclick={plan_oeffnen}>
			<Symbol name="kalender" groesse="1.55em" /><span>Planen</span>
		</button>
		<button
			type="button"
			onclick={() => einkaufsformular?.requestSubmit()}
			class:stand={einkauf.fertig}
			disabled={data.fehlt.length === 0 || kauft}
			aria-label={data.fehlt.length === 0
				? einkauf.vorlesen
				: `${einkauf.text} ${data.fehlt.length}: ${data.fehlt.join(', ')} auf die Liste`}
		>
			<Symbol name={einkauf.fertig ? 'haken' : 'wagen'} groesse="1.55em" /><span>{einkauf.text}</span>
			{#if data.fehlt.length > 0}<span class="zahl" aria-hidden="true">{data.fehlt.length}</span>{/if}
		</button>
		<button type="button" onclick={teilen}>
			<Symbol name="teilen" groesse="1.55em" /><span>Teilen</span>
		</button>
	</div>
	<form
		method="POST"
		action="?/einkaufen"
		hidden
		bind:this={einkaufsformular}
		use:enhance={mit_anzeige(
			(ja) => (kauft = ja),
			netz_sicher('die Einkaufsliste', async (eingang) => {
				const { result } = eingang;
				if (result.type === 'success') {
					const n = Number((result.data as { eingetragen?: number })?.eingetragen ?? 0);
					hinweis_zeigen({ text: n === 0 ? 'Steht schon alles auf der Liste.' : n === 1 ? '1 Sache auf der Liste' : `${n} Sachen auf der Liste` });
				} else if (result.type === 'failure') hinweis_zeigen({ text: 'Das hat nicht geklappt.' });
				await uebernehmen(eingang, { reset: false });
			})
		)}
	>
		<input type="hidden" name="portionen" value={portionen} />
	</form>

	{#if data.rezept.beschreibung}<p class="beschreibung">{data.rezept.beschreibung}</p>{/if}

	<section>
		<div class="zutatenkopf">
			<h2>Zutaten</h2>
			{#if data.zutaten.length > 0}<Portionenzahl wert={portionen} mit_wort onwert={portionen_waehlen} />{/if}
		</div>
		{#if data.zutaten.length === 0}
			<a class="leerzeile" href={bearbeiten}>
				<Symbol name="plus" groesse="1.2em" /> Zutaten eintragen
			</a>
		{:else}
			<ul class="zeilen">
				{#each data.zutaten as z (z.id)}
					<li class="zutat">
						<span class="bezeichnung">
							{z.bezeichnung}
							{#if z.status === 'fehlt'}<span class="status fehlt">fehlt</span>
							{:else if z.status === 'knapp'}<span class="status fehlt">knapp</span>
							{:else if z.status === 'liste'}<span class="status liste">auf der Liste</span>{/if}
						</span>
						{#if z.menge !== null}
							<span class="menge">{menge_zeigen(z.menge, z.einheit)}</span>
						{/if}
					</li>
				{/each}
			</ul>
			{#if umrechenbar}
				<button type="button" class="textknopf" onclick={() => (nach_zutat = true)}>Nach einer Zutat rechnen</button>
			{/if}
		{/if}
	</section>

	<section>
		<div class="zubereitungskopf">
			<h2>Zubereitung</h2>
			{#if abhaken && geschafft > 0}
				<span class="stand">{geschafft} von {schritte.length}</span>
				<button type="button" class="textknopf" onclick={() => erledigt_merken([])}>Zurücksetzen</button>
			{/if}
		</div>
		{#if schritte.length === 0}
			<a class="leerzeile" href={bearbeiten}>
				<Symbol name="plus" groesse="1.2em" /> Zubereitung schreiben
			</a>
		{:else}
			<ol class="schritte" class:abhaken>
				{#each schritte as s, i (s.id)}
					{@const d = s.anzeige}
					{@const da = abhaken && erledigt.includes(s.id)}
					<li class:da>
						{#if abhaken}
							<button
								type="button"
								class="nr"
								onclick={() => schritt_abhaken(s.id)}
								aria-pressed={da}
								aria-label="Schritt {i + 1} erledigt"
							>
								{#if da}
									<Symbol name="haken" groesse="18px" />
								{:else}{i + 1}{/if}
							</button>
						{:else}
							<span class="nr" aria-hidden="true">{i + 1}</span>
						{/if}
						<div class="schritt">
							{#if s.abschnitt}
								<strong class="abschnitt">
									{#if s.aus}<a href={pfad(`/rezepte/${s.aus.id}`)}>{s.abschnitt}</a>{:else}{s.abschnitt}{/if}
								</strong>
							{/if}
							<p>{#each d.teile as t, j (j)}{#if t.zutat}<strong class="zutatwort">{t.text}</strong>{:else}{t.text}{/if}{/each}</p>
							{#if d.zeiten.length + d.hitze.length + s.zutaten.length > 0}
								<ul class="marken" aria-label="Im Schritt">
									{#each d.zeiten as z, j (j)}
										<li class="marke betont"><Symbol name="uhr" groesse="1em" />{z.text}</li>
									{/each}
									{#each d.hitze as h, j (j)}
										<li class="marke betont"><Symbol name="hitze" groesse="1em" />{h.text}</li>
									{/each}
									{#each s.zutaten as z (z.id)}
										<li class="marke">{zutat_marke(z)}</li>
									{/each}
								</ul>
							{/if}
							{#if s.bildId}
								<img class="schrittfoto" src={pfad(`/rezepte/${s.rezeptId}/schrittbild/${s.bildId}`)} alt="Foto zu Schritt {i + 1}" loading="lazy" />
							{/if}
						</div>
					</li>
				{/each}
			</ol>
		{/if}
		{#if data.rezept.quelle}
			<p class="quelle">
				Quelle:
				{#if /^https?:\/\//i.test(data.rezept.quelle)}
					<a href={data.rezept.quelle} target="_blank" rel="noopener noreferrer">{quelle_kurz(data.rezept.quelle)}</a>
				{:else}
					{data.rezept.quelle}
				{/if}
			</p>
		{/if}
		{#if data.varianten.length > 0}
			<p class="quelle">
				{data.rezept.varianteVon ? 'Auch so:' : data.varianten.length === 1 ? 'Variante:' : 'Varianten:'}
				{#each data.varianten as v, i (v.id)}{#if i > 0}, {/if}<a href={pfad(`/rezepte/${v.id}`)}>{v.titel}</a>{/each}
			</p>
		{/if}
	</section>
</Seite>

<!-- Je Rezept ein eigener: Wer beim Kochen auf „Zeit ist um“ eines anderen tippt, nähme sonst Seite und Haken dorthin mit. -->
{#key data.rezept.id}
	<Kochmodus
		offen={kochen}
		rezept={data.kochen}
		gewaehlt={portionen}
		bild={data.rezept.hatBild ? bildadresse : null}
		ich={data.benutzer
			? { id: data.benutzer.id, name: data.benutzer.anzeigename, farbe: data.benutzer.farbe, bildUrl: data.benutzer.bildUrl }
			: null}
		waage={data.waage}
		onschliessen={() => (kochen = false)}
		onverbrauch={data.im_vorrat
			? () => {
					kochen = false;
					void verbrauch?.oeffnen(Date.now() - kocht_seit);
				}
			: undefined}
	/>
	<VerbrauchBlatt
		bind:this={verbrauch}
		rezeptId={data.rezept.id}
		portionen={data.kochen.portionen}
		onzu={() => {
			if (von_heute) history.back();
			von_heute = false;
		}}
	/>
{/key}

<NachZutat
	offen={nach_zutat}
	zutaten={data.mengen_im_rezept}
	im_rezept={data.rezept.portionen}
	portionen={data.portionen}
	onwahl={(n) => {
		nach_zutat = false;
		portionen_waehlen(n);
	}}
	onschliessen={() => (nach_zutat = false)}
/>

<!-- --- Blatt: Auf den Plan --- -->
<Blatt offen={plan_offen} titel="Auf den Plan" klein onschliessen={plan_schliessen}>
	{#snippet links()}
		<button type="button" class="kopfknopf" onclick={plan_schliessen}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="submit" form="planformular" class="kopfknopf fett" disabled={plan_tag === null || plan_sendet}>
			Sichern
		</button>
	{/snippet}

	<form
		id="planformular"
		method="POST"
		action="?/planen"
		class="planblatt"
		use:enhance={mit_anzeige(
			(ja) => {
				plan_sendet = ja;
				if (ja) plan_fehler = null;
			},
			netz_sicher(
				'das Essen',
				async (eingang) => {
					const { result } = eingang;
					if (result.type === 'failure') return void (plan_fehler = String((result.data as { fehler?: string })?.fehler ?? 'Das hat nicht geklappt.'));
					if (result.type === 'success') {
						const d = result.data as { geplant: string; eingetragen: number };
						plan_offen = false;
						hinweis_zeigen({
							text:
								`Für ${tag_kurz(d.geplant)} geplant` +
								(d.eingetragen > 0 ? `, ${d.eingetragen} auf der Liste` : '')
						});
					}
					await uebernehmen(eingang, { reset: false });
				},
				NEU,
				{ ohne_netz: () => (plan_fehler = 'Keine Verbindung – noch nichts geplant.') }
			)
		)}
	>
		<input type="hidden" name="datum" value={plan_tag ?? ''} />
		<input type="hidden" name="portionen" value={portionen} />
		<input type="hidden" name="liste" value={plan_liste && data.fehlt.length > 0 ? 'an' : 'aus'} />

		{#each wochen as w (w.name)}
			<h3>{w.name}</h3>
			<div class="chips" role="group" aria-label={w.name}>
				{#each w.tage as tag (tag)}
					{@const vorbei = tag < data.heute}
					<button
						type="button"
						class="chip"
						class:heute={tag === data.heute}
						aria-pressed={plan_tag === tag}
						aria-label="{tag_kurz(tag)}{belegt.has(tag) ? ', schon etwas geplant' : ''}"
						disabled={vorbei}
						onclick={() => (plan_tag = tag)}
					>
						<span class="wtag">{kurztag(tag)}</span>
						<span class="zahl">{Number(tag.slice(8))}</span>
						<span class="punkt" class:sichtbar={belegt.has(tag)} aria-hidden="true"></span>
					</button>
				{/each}
			</div>
		{/each}

		<div class="karte">
			<label class="zeile">
				<span>Danach</span>
				<input
					type="date"
					min={danach_ab}
					value={plan_danach}
					onchange={(e) => {
						// Chrome meldet beim Tippen jede Ziffer, aus „2“ wird erst einmal das Jahr 2. Das gilt nicht und bleibt stehen.
						const v = e.currentTarget.value;
						if (v >= danach_ab) plan_tag = v;
					}}
					onblur={(e) => (e.currentTarget.value = plan_danach)}
				/>
			</label>
			<Schalter text="Fehlendes gleich auf die Liste" bind:checked={plan_liste} disabled={data.fehlt.length === 0} />
		</div>
		<p class="fussnote">
			{#if data.fehlt.length === 0}
				Für dieses Rezept ist alles da oder steht schon auf der Liste.
			{:else}
				Fehlt oder reicht nicht: {data.fehlt.join(', ')}.
			{/if}
		</p>
		{#if plan_fehler}<p class="fussnote fehler" role="alert">{plan_fehler}</p>{/if}
	</form>
</Blatt>

<Aktionsblatt
	offen={frage}
	aktionen={[{ text: 'Änderungen verwerfen', zerstoerend: true, tun: verwerfen }]}
	abbrechen_text="Weiter bearbeiten"
	onabbrechen={() => (frage = false)}
/>

<style>
	/* --- Kochbuch-Ansicht (2026-12-05) --- */
	.titelbild {
		display: block;
		width: 100%;
		aspect-ratio: 3 / 2;
		object-fit: cover;
		border-radius: var(--radius-gross);
		background: var(--ruhend);
		margin-bottom: var(--raum-4);
	}

	/* Am breiten Bildschirm ein Band statt eines Plakats: die Zutaten
	   sollen ohne Scrollen zu sehen sein. */
	@media (min-width: 900px) {
		.titelbild {
			aspect-ratio: auto;
			height: min(34vh, 320px);
		}
	}

	/* Wie die Knöpfe unter dem Namen in Kontakte: feste Viertel. */
	.knopfreihe {
		display: grid;
		grid-template-columns: repeat(4, 1fr);
		gap: var(--raum-2);
		margin-bottom: var(--raum-5);
	}

	.knopfreihe button {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 4px;
		min-height: 64px;
		padding: var(--raum-2) 0;
		border: none;
		border-radius: var(--radius-gross);
		background: var(--flaeche);
		color: var(--akzent);
		font: inherit;
		font-size: var(--fussnote);
		font-weight: 500;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
		transition: transform 0.12s ease-out, background 0.12s;
	}

	.knopfreihe button:active:not(:disabled) {
		transform: scale(0.96);
		background: var(--flaeche-gedrueckt);
	}

	.knopfreihe button:disabled {
		color: var(--text-dritt);
		cursor: default;
	}

	/* „Alles da“ ist eine Auskunft, kein gesperrter Knopf: gut lesbar. */
	.knopfreihe button.stand:disabled {
		color: var(--text-zweit);
	}

	.knopfreihe .zahl {
		position: absolute;
		top: 6px;
		right: calc(50% - 22px);
		min-width: 18px;
		height: 18px;
		padding: 0 5px;
		border-radius: 9px;
		background: var(--signal-knapp-flaeche);
		color: #fff;
		font-size: 11px;
		font-weight: 700;
		line-height: 18px;
		text-align: center;
	}

	.status {
		margin-left: var(--raum-2);
		font-size: var(--fussnote);
		font-weight: 500;
	}

	.status.fehlt {
		color: var(--signal-knapp);
	}

	.status.liste {
		color: var(--text-zweit);
	}

	.leerzeile {
		display: flex;
		align-items: center;
		gap: var(--raum-2);
		width: 100%;
		min-height: var(--treffflaeche);
		padding: var(--raum-2) var(--raum-4);
		border: none;
		border-radius: var(--radius-gross);
		background: var(--flaeche);
		color: var(--akzent);
		font: inherit;
		font-size: var(--koerper);
		text-align: left;
		text-decoration: none;
		cursor: pointer;
	}

	.schritte {
		list-style: none;
		margin: 0;
		padding: 0 var(--raum-1);
		display: flex;
		flex-direction: column;
		gap: var(--raum-4);
	}

	.schritte > li {
		display: grid;
		grid-template-columns: 28px 1fr;
		gap: var(--raum-3);
		align-items: start;
	}

	.schritte .nr {
		display: grid;
		place-items: center;
		width: 28px;
		height: 28px;
		border-radius: 50%;
		background: var(--akzent-leise);
		color: var(--akzent);
		font-weight: 700;
		font-size: var(--unterzeile);
		font-variant-numeric: tabular-nums;
	}

	.schritte p {
		margin: 0;
		font-size: var(--koerper);
		line-height: 1.5;
		padding-top: 2px;
	}

	.schritt {
		min-width: 0;
	}

	/* --- Abhaken als Zeitleiste (Einstellung, 2026-12-06) --- */
	.zubereitungskopf {
		display: flex;
		align-items: baseline;
		gap: var(--raum-2);
	}

	.zubereitungskopf h2 {
		flex: 1;
	}

	.zubereitungskopf .stand {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	.zubereitungskopf .textknopf {
		padding-right: 0;
	}

	.schritte.abhaken > li {
		position: relative;
	}

	/* Die Linie läuft von Nummer zu Nummer; erledigt ist sie farbig. */
	.schritte.abhaken > li:not(:last-child)::before {
		content: '';
		position: absolute;
		left: 13px;
		top: 32px;
		bottom: calc(-1 * var(--raum-4) + 4px);
		width: 2px;
		border-radius: 1px;
		background: var(--linie);
	}

	.schritte.abhaken > li.da:not(:last-child)::before {
		background: var(--akzent);
	}

	button.nr {
		border: none;
		padding: 0;
		font: inherit;
		font-weight: 700;
		font-size: var(--unterzeile);
		cursor: pointer;
		/* Treffläche 44 pt, sichtbar bleibt der Kreis. */
		position: relative;
	}

	button.nr::after {
		content: '';
		position: absolute;
		inset: -8px;
	}

	.da button.nr {
		background: var(--akzent);
		color: var(--text-auf-akzent);
	}

	.da .schritt {
		color: var(--text-zweit);
	}

	.da .schrittfoto {
		opacity: 0.6;
	}

	.schritte .zutatwort {
		font-weight: 600;
	}

	/* Was im Schritt steckt: Zeit und Hitze in der Akzentfarbe, die
	   Zutaten mit Menge ruhig daneben. */
	.marken {
		list-style: none;
		margin: var(--raum-2) 0 0;
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: 6px;
	}

	.marke {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		min-width: 0;
		overflow-wrap: anywhere;
		padding: 3px 10px;
		border-radius: 999px;
		/* --ruhend, nicht --flaeche: Rechts in der geteilten Ansicht ist
		   der Grund selbst weiß. */
		background: var(--ruhend);
		color: var(--text-zweit);
		font-size: var(--unterzeile);
		line-height: 1.3;
	}

	.marke.betont {
		background: var(--akzent-leise);
		color: var(--akzent);
		font-weight: 600;
	}

	.schrittfoto {
		display: block;
		width: 100%;
		max-width: 420px;
		aspect-ratio: 4 / 3;
		object-fit: cover;
		border-radius: var(--radius);
		background: var(--ruhend);
		margin-top: var(--raum-3);
	}

	.schritte .abschnitt {
		display: block;
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		padding-top: 4px;
	}

	.schritte .abschnitt a {
		color: var(--akzent);
		text-decoration: none;
	}

	section {
		margin-bottom: var(--raum-5);
	}

	h2 {
		font-size: var(--titel-3);
		font-weight: 700;
		padding: 0 var(--raum-1) var(--raum-2);
	}

	.zutatenkopf {
		display: flex;
		/* Bei großer Schrift auf dem kleinen iPhone passt beides nicht nebeneinander. */
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-2);
		padding-right: var(--raum-3);
	}

	.zutatenkopf h2 {
		padding-bottom: 0;
	}

	.beschreibung {
		padding: 0 var(--raum-1) var(--raum-5);
		line-height: 1.5;
		white-space: pre-line;
	}

	/* --- Zutaten --- */
	.zeilen {
		list-style: none;
		margin: 0;
		padding: 0;
		background: var(--flaeche);
		border-radius: var(--radius-gross);
		border: 0.5px solid var(--linie);
		overflow: hidden;
	}

	.zutat {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-3);
		min-height: var(--treffflaeche);
		padding: var(--raum-2) var(--raum-4);
	}

	.bezeichnung {
		font-size: var(--koerper);
	}

	.menge {
		font-family: var(--schrift-menge);
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	.quelle {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: var(--raum-2) var(--raum-4) 0;
	}

	.quelle a {
		color: var(--akzent);
	}

	.textknopf {
		background: none;
		border: none;
		color: var(--akzent);
		font-size: var(--unterzeile);
		cursor: pointer;
		padding: 0 var(--raum-4);
		min-height: var(--treffflaeche);
	}

	.textknopf:disabled {
		color: var(--text-dritt);
		cursor: default;
	}

	.fussnote {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: var(--raum-2) var(--raum-4) 0;
	}

	.planblatt h3 {
		font-size: var(--hinweis);
		font-weight: 600;
		padding: var(--raum-3) var(--raum-1) var(--raum-2);
	}

	.planblatt h3:first-of-type {
		padding-top: 0;
	}

	.chips {
		display: grid;
		grid-template-columns: repeat(7, 1fr);
		gap: var(--raum-1);
	}

	.chip {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: 2px;
		min-height: 58px;
		padding: 6px 0 4px;
		border: 0.5px solid var(--linie);
		border-radius: var(--radius);
		background: var(--flaeche);
		color: var(--text);
		font: inherit;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.chip .wtag {
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.chip .zahl {
		font-size: var(--koerper);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
	}

	.chip.heute .zahl {
		color: var(--akzent);
	}

	.chip .punkt {
		width: 5px;
		height: 5px;
		border-radius: 50%;
		background: transparent;
	}

	.chip .punkt.sichtbar {
		background: var(--text-zweit);
	}

	.chip[aria-pressed='true'] {
		background: var(--akzent);
		border-color: var(--akzent);
		color: var(--text-auf-akzent);
	}

	.chip[aria-pressed='true'] .wtag,
	.chip[aria-pressed='true'].heute .zahl {
		color: var(--text-auf-akzent);
	}

	.chip[aria-pressed='true'] .punkt.sichtbar {
		background: var(--text-auf-akzent);
	}

	.chip:disabled {
		opacity: 0.35;
		cursor: default;
	}

	/* --- Gruppierte Zeilen in den Blättern --- */
	.karte {
		background: var(--flaeche);
		border-radius: var(--radius-gross);
		border: 0.5px solid var(--linie);
		overflow: hidden;
	}

	.planblatt .karte {
		margin-top: var(--raum-4);
	}

	.karte > :global(* + *) {
		border-top: 0.5px solid var(--linie);
	}

	.zeile {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-4);
		min-height: var(--treffflaeche);
		padding: var(--raum-2) var(--raum-4);
		font-size: var(--koerper);
	}

	.zeile input[type='date'] {
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		text-align: right;
		min-width: 0;
	}

	.fehler {
		color: var(--signal-leer);
		font-size: var(--unterzeile);
		padding: var(--raum-2) var(--raum-4) 0;
	}

	@media print {
		.knopfreihe,
		.textknopf,
		.stand,
		.status,
		.zutatenkopf :global(.portionen button) {
			display: none;
		}

		/* Mit `overflow: hidden` oder als Flexbox bricht Safari eine Liste nicht um, sondern schiebt sie ganz auf die nächste Seite. */
		.zeilen {
			overflow: visible;
			border: none;
		}

		.schritte {
			display: block;
		}

		.zutat {
			min-height: 0;
			padding: var(--raum-1);
			break-inside: avoid;
		}

		.schritte > li {
			margin-bottom: var(--raum-4);
			break-inside: avoid;
		}

		h2 {
			break-after: avoid;
		}
	}
</style>
