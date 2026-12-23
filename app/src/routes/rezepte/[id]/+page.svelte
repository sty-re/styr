<script lang="ts">
	import { enhance } from '$app/forms';
	import { menge_zeigen } from '#lib/menge';
	import { invalidateAll } from '$app/navigation';
	import Seite from '#lib/components/Seite.svelte';
	import Seitenkopf from '#lib/components/Seitenkopf.svelte';
	import ZurueckLeiste from '#lib/components/ZurueckLeiste.svelte';
	import Blatt from '#lib/components/Blatt.svelte';
	import Aktionsblatt from '#lib/components/Aktionsblatt.svelte';
	import Schalter from '#lib/components/Schalter.svelte';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { am_netz, keine_verbindung, netz_sicher } from '#lib/netz';
	import { kurzdatum, tag_verschieben } from '#lib/termine';
	import Symbol from '#lib/components/Symbol.svelte';
	import Vorschlagsfeld from '#lib/components/Vorschlagsfeld.svelte';
	import Wischzeile from '#lib/components/Wischzeile.svelte';
	import { bild_verkleinern } from '#lib/bild';
	import { pfad } from '#lib/pfad';
	import { quelle_kurz } from '#lib/rezept_lesen';
	import Kochmodus from '#lib/components/Kochmodus.svelte';
	import VerbrauchBlatt from '#lib/components/VerbrauchBlatt.svelte';
	import { page } from '$app/state';
	import { replaceState, beforeNavigate, afterNavigate, goto } from '$app/navigation';
	import { kochschritte } from '#lib/kochschritte';
	import { schritt_details, zutat_marke } from '#lib/schritt_details';
	import type { PageData, ActionData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	let eingabe = $state('');

	/* Was schon im Rezept steht, wird nicht vorgeschlagen – zweimal
	   Mehl in einer Zutatenliste waere der Anfang vom Datenmuell. */
	const schon_drin = $derived(
		new Set(data.zutaten.map((z) => z.bezeichnung.toLowerCase()))
	);

	/* --- Zutat löschen über die Wischgeste ------------------------ */
	let loeschformulare: Record<string, HTMLFormElement | undefined> = $state({});
	const zutat_entfernen = (id: string) => loeschformulare[id]?.requestSubmit();

	/* --- Bild ------------------------------------------------------ */
	let dateifeld: HTMLInputElement | undefined = $state();
	let laedt = $state(false);
	let bildfehler: string | null = $state(null);
	/**
	 * Hängt an der Adresse des Bildes und ändert sich beim Austausch.
	 * Ohne das zeigte der Browser nach dem Hochladen weiter das alte –
	 * die Adresse bleibt ja dieselbe.
	 */
	let stand = $state(0);

	const bildadresse = $derived(pfad(`/rezepte/${data.rezept.id}/bild${stand ? `?v=${stand}` : ''}`));

	async function bild_waehlen(e: Event) {
		const datei = (e.currentTarget as HTMLInputElement).files?.[0];
		if (!datei) return;

		laedt = true;
		bildfehler = null;
		try {
			// Verkleinern passiert hier, nicht auf dem Server: Ein
			// iPhone-Foto wiegt roh ein paar Megabyte, und die will
			// niemand durchs Tailnet schieben, nur damit sie danach
			// kleiner werden.
			const klein = await bild_verkleinern(datei);
			const antwort = await fetch(pfad(`/rezepte/${data.rezept.id}/bild`), {
				method: 'POST',
				headers: { 'content-type': 'image/jpeg' },
				body: klein
			});
			if (!antwort.ok) throw new Error(`Der Server hat es nicht angenommen (${antwort.status}).`);
			stand = Date.now();
			await invalidateAll();
		} catch (fehler) {
			bildfehler = fehler instanceof Error ? fehler.message : 'Das Bild ließ sich nicht laden.';
		} finally {
			laedt = false;
			if (dateifeld) dateifeld.value = '';
		}
	}

	async function bild_entfernen() {
		laedt = true;
		bildfehler = null;
		try {
			await fetch(pfad(`/rezepte/${data.rezept.id}/bild`), { method: 'DELETE' });
			stand = Date.now();
			await invalidateAll();
		} finally {
			laedt = false;
		}
	}


	/* --- Tage ------------------------------------------------------ */
	const kurztag_format = new Intl.DateTimeFormat('de-DE', { weekday: 'short', timeZone: 'UTC' });
	const kurztag = (tag: string) => kurztag_format.format(new Date(`${tag}T00:00:00Z`)).replace('.', '');
	/** "Di, 25.11." wie in der Torterei. */
	const tag_kurz = (tag: string) => `${kurztag(tag)}, ${kurzdatum(tag)}`;

	const unterzeile = $derived(
		[
			`${data.rezept.portionen} ${data.rezept.portionen === 1 ? 'Portion' : 'Portionen'}`,
			data.rezept.dauerMinuten ? dauer_zeigen(data.rezept.dauerMinuten) : null,
			data.demnaechst ? `geplant am ${tag_kurz(data.demnaechst)}` : null,
			data.zuletzt ? `zuletzt am ${tag_kurz(data.zuletzt)}` : null
		]
			.filter(Boolean)
			.join(' · ')
	);

	/* Kochmodus (2026-12-04): ganzer Bildschirm, ein Schritt nach dem
	   anderen, das Display bleibt an. lib/components/Kochmodus.svelte. */
	let kochen = $state(false);
	/** Der dritte Knopf: „Einkaufen“, oder was stattdessen gilt. */
	const einkauf = $derived(
		data.einkaufsstand === 'da'
			? { text: 'Alles da', fertig: true, vorlesen: 'Alles da, nichts einzukaufen' }
			: data.einkaufsstand === 'liste'
				? { text: 'Auf Liste', fertig: true, vorlesen: 'Was fehlt, steht schon auf der Einkaufsliste' }
				: { text: 'Einkaufen', fertig: false, vorlesen: 'Einkaufen – es fehlt nichts Bekanntes' }
	);
	const kochbar = $derived(data.zutaten.length > 0 || !!data.rezept.anleitung?.trim());

	/** 45 → "45 Min.", 90 → "1 Std. 30 Min." */
	function dauer_zeigen(min: number) {
		const std = Math.floor(min / 60);
		const rest = min % 60;
		return [std ? `${std} Std.` : '', rest ? `${rest} Min.` : ''].filter(Boolean).join(' ');
	}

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
	let frage = $state<'plan' | 'bearbeiten' | 'loeschen' | null>(null);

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
		if (plan_tag !== null) frage = 'plan';
		else plan_offen = false;
	}

	/* --- Bearbeiten wie in Kontakte (2026-12-05) -------------------- *
	 * Vorher stand das Rezept als Formular da: Zutatenfeld, Textfeld und
	 * "Sichern" mitten im Lesen, dazu ein Blatt für Name und Portionen.
	 * Jetzt liest man ein Kochbuch; "Bearbeiten" in der Leiste macht
	 * dieselbe Seite bearbeitbar, "Fertig" sichert Name, Portionen und
	 * Zubereitung in einem Griff. Zutaten und Bild gehen weiter sofort. */
	let bearbeiten = $state(false);
	let titel = $state('');
	let portionen = $state(4);
	let anleitung = $state('');
	let bearbeiten_fehler: string | null = $state(null);
	let rezeptformular: HTMLFormElement | undefined = $state();
	let loeschformular: HTMLFormElement | undefined = $state();
	const geaendert = $derived(
		bearbeiten &&
			(titel !== data.rezept.titel ||
				portionen !== data.rezept.portionen ||
				anleitung.trim() !== (data.rezept.anleitung ?? '').trim())
	);

	function bearbeiten_starten() {
		titel = data.rezept.titel;
		portionen = data.rezept.portionen;
		anleitung = data.rezept.anleitung ?? '';
		bearbeiten_fehler = null;
		bearbeiten = true;
		window.scrollTo({ top: 0 });
	}

	function fertig() {
		if (!geaendert) bearbeiten = false;
		else rezeptformular?.requestSubmit();
	}

	/* Wegnavigieren mit ungesicherten Änderungen fragt nach; ein anderes
	   Rezept (geteilte Ansicht) beginnt immer im Lesen. */
	let ziel: URL | null = null;
	/* Nach dem Löschen gibt es nichts mehr zu sichern: Die Weiterleitung
	   zur Rezeptliste darf nicht an der Rückfrage hängen bleiben (styr-intern #22). */
	let geloescht = false;
	beforeNavigate((nav) => {
		if (geaendert && !geloescht && nav.type !== 'leave' && !nav.willUnload) {
			nav.cancel();
			ziel = nav.to?.url ?? null;
			frage = 'bearbeiten';
		}
	});
	/* „Was ist verbraucht?“ nach dem Kochen (2026-12-14). Wer über die
	   Kachel unter Heute kam, ist danach wieder dort. */
	let verbrauch: VerbrauchBlatt | undefined = $state();
	let von_heute = false;

	afterNavigate(({ from }) => {
		bearbeiten = false;
		kochen = false;
		geloescht = false;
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
			void verbrauch?.oeffnen(false);
		}
	});

	function verwerfen() {
		if (frage === 'plan') plan_offen = false;
		if (frage === 'bearbeiten') {
			bearbeiten = false;
			// Wer weg wollte, kommt nach dem Verwerfen auch dort an.
			if (ziel) void goto(ziel);
		}
		ziel = null;
		frage = null;
	}

	/* --- Einkaufen -------------------------------------------------- */
	let einkaufsformular: HTMLFormElement | undefined = $state();
	let kauft = $state(false);

	/* --- Zubereitung zum Lesen -------------------------------------- */
	const schritte = $derived(kochschritte(data.rezept.anleitung));

	/* Was im Schritt steckt (2026-12-06, Entwurf „A“): Zutaten fett
	   und mit Menge darunter, Zeit und Hitze als Marken. Liest nur mit –
	   lib/schritt_details.ts. */
	const details = $derived(schritte.map((s) => schritt_details(s.text, data.zutaten)));

	/* --- Schritte abhaken (2026-12-06, Entwurf „C“) --------------- *
	 * Nur wer es in den Einstellungen anschaltet: Dann wird die
	 * Zubereitung zur Zeitleiste, ein Tipp auf die Nummer hakt den
	 * Schritt ab. Gemerkt wird je Rezept im Tab, wie im Kochmodus.     */
	const abhaken = $derived(!!data.benutzer?.schritteAbhaken);
	let erledigt = $state<number[]>([]);
	const erledigt_schluessel = (id: string) => `styr-schritte-${id}`;

	$effect(() => {
		const id = data.rezept.id;
		try {
			const roh = JSON.parse(sessionStorage.getItem(erledigt_schluessel(id)) ?? '[]');
			erledigt = Array.isArray(roh) ? roh.filter((x) => Number.isInteger(x)) : [];
		} catch {
			erledigt = [];
		}
	});

	function erledigt_merken(neu: number[]) {
		erledigt = neu;
		try {
			if (neu.length > 0) sessionStorage.setItem(erledigt_schluessel(data.rezept.id), JSON.stringify(neu));
			else sessionStorage.removeItem(erledigt_schluessel(data.rezept.id));
		} catch {
			/* privat oder voll – dann eben nicht */
		}
	}

	const schritt_abhaken = (i: number) =>
		erledigt_merken(erledigt.includes(i) ? erledigt.filter((x) => x !== i) : [...erledigt, i]);

	/* --- Fotos zu den Schritten (2026-12-06, Entwurf „B“) --------- *
	 * Nur dort, wo eins hilft: Jeder Schritt kann ein Foto bekommen,
	 * keiner muss. Sie hängen an der gesicherten Zubereitung und ziehen
	 * beim Umschreiben mit (lib/server/schrittbilder.ts). Jede Id ist
	 * ein Foto für immer – deshalb braucht die Adresse keinen Stand.   */
	const schrittbild = $derived(new Map(data.schrittbilder.map((b) => [b.nr, b.id])));
	const schrittbild_adresse = (id: string) => pfad(`/rezepte/${data.rezept.id}/schrittbild/${id}`);
	let schrittdateifeld: HTMLInputElement | undefined = $state();
	let schrittfoto_fuer: number | null = null;
	let schrittfoto_laedt: number | null = $state(null);
	let schrittfoto_fehler: string | null = $state(null);

	function schrittfoto_waehlen(nr: number) {
		schrittfoto_fuer = nr;
		schrittdateifeld?.click();
	}

	async function schrittfoto_geladen(e: Event) {
		const datei = (e.currentTarget as HTMLInputElement).files?.[0];
		const nr = schrittfoto_fuer;
		if (!datei || nr === null) return;
		schrittfoto_laedt = nr;
		schrittfoto_fehler = null;
		try {
			const klein = await bild_verkleinern(datei);
			const antwort = await fetch(pfad(`/rezepte/${data.rezept.id}/schrittbild?nr=${nr}`), {
				method: 'POST',
				headers: { 'content-type': 'image/jpeg' },
				body: klein
			});
			if (!antwort.ok) throw new Error(`Der Server hat es nicht angenommen (${antwort.status}).`);
			await invalidateAll();
		} catch (fehler) {
			schrittfoto_fehler = fehler instanceof Error ? fehler.message : 'Das Foto ließ sich nicht laden.';
		} finally {
			schrittfoto_laedt = null;
			if (schrittdateifeld) schrittdateifeld.value = '';
		}
	}

	async function schrittfoto_entfernen(nr: number) {
		const id = schrittbild.get(nr);
		if (!id) return;
		schrittfoto_laedt = nr;
		schrittfoto_fehler = null;
		try {
			await fetch(schrittbild_adresse(id), { method: 'DELETE' });
			await invalidateAll();
		} finally {
			schrittfoto_laedt = null;
		}
	}

	/* --- Teilen ----------------------------------------------------- *
	 * Als Text, damit es in Nachrichten, Notizen und Mail gleich gut
	 * ankommt; das Bild dazu, wo das System Dateien teilen kann.      */
	function rezept_als_text() {
		const teile = [data.rezept.titel];
		if (data.zutaten.length > 0) {
			teile.push(
				`Zutaten (${data.rezept.portionen} ${data.rezept.portionen === 1 ? 'Portion' : 'Portionen'}):\n` +
					data.zutaten
						.map((z) => {
							const m = menge_zeigen(z.menge, z.einheit);
							return `• ${m ? `${m} ` : ''}${z.bezeichnung}`;
						})
						.join('\n')
			);
		}
		if (data.rezept.anleitung) teile.push(`Zubereitung:\n${data.rezept.anleitung}`);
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
			{#if bearbeiten}
				<button type="button" class="leistenknopf fett" onclick={fertig} disabled={!titel.trim()}>Fertig</button>
			{:else}
				<button type="button" class="leistenknopf" onclick={bearbeiten_starten}>Bearbeiten</button>
			{/if}
		{/snippet}
	</ZurueckLeiste>

	<Seitenkopf titel={bearbeiten ? titel || data.rezept.titel : data.rezept.titel} unterzeile={bearbeiten ? undefined : unterzeile} />

	<!-- `capture` fehlt bewusst: So lässt die Fotomediathek sich
	     genauso wählen wie die Kamera. -->
	<input type="file" accept="image/*" bind:this={dateifeld} onchange={bild_waehlen} class="versteckt" />
	<input type="file" accept="image/*" bind:this={schrittdateifeld} onchange={schrittfoto_geladen} class="versteckt" />

	{#if !bearbeiten}
		<!-- ===================== Lesen ===================== -->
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
			use:enhance={() => {
				kauft = true;
				return async ({ result, update }) => {
					kauft = false;
					if (result.type === 'error' && am_netz(result.error)) {
						keine_verbindung('die Einkaufsliste');
						return;
					}
					if (result.type === 'success') {
						const n = Number((result.data as { eingetragen?: number })?.eingetragen ?? 0);
						hinweis_zeigen({ text: n === 0 ? 'Steht schon alles auf der Liste.' : n === 1 ? '1 Sache auf der Liste' : `${n} Sachen auf der Liste` });
					} else hinweis_zeigen({ text: 'Das hat nicht geklappt.' });
					await update({ reset: false });
				};
			}}
		></form>

		<section>
			<h2>Zutaten{data.zutaten.length > 0 ? ` · ${data.rezept.portionen} ${data.rezept.portionen === 1 ? 'Portion' : 'Portionen'}` : ''}</h2>
			{#if data.zutaten.length === 0}
				<button type="button" class="leerzeile" onclick={bearbeiten_starten}>
					<Symbol name="plus" groesse="1.2em" /> Zutaten eintragen
				</button>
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
			{/if}
		</section>

		<section>
			<div class="zubereitungskopf">
				<h2>Zubereitung</h2>
				{#if abhaken && erledigt.length > 0}
					<span class="stand">{Math.min(erledigt.length, schritte.length)} von {schritte.length}</span>
					<button type="button" class="textknopf" onclick={() => erledigt_merken([])}>Zurücksetzen</button>
				{/if}
			</div>
			{#if schritte.length === 0}
				<button type="button" class="leerzeile" onclick={bearbeiten_starten}>
					<Symbol name="plus" groesse="1.2em" /> Zubereitung schreiben
				</button>
			{:else}
				<ol class="schritte" class:abhaken>
					{#each schritte as s, i (i)}
						{@const d = details[i]}
						{@const foto = schrittbild.get(i)}
						{@const da = abhaken && erledigt.includes(i)}
						<li class:da>
							{#if abhaken}
								<button
									type="button"
									class="nr"
									onclick={() => schritt_abhaken(i)}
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
								{#if s.abschnitt}<strong class="abschnitt">{s.abschnitt}</strong>{/if}
								<p>{#each d.teile as t, j (j)}{#if t.zutat}<strong class="zutatwort">{t.text}</strong>{:else}{t.text}{/if}{/each}</p>
								{#if d.zeiten.length + d.hitze.length + d.zutaten.length > 0}
									<ul class="marken" aria-label="Im Schritt">
										{#each d.zeiten as z, j (j)}
											<li class="marke betont"><Symbol name="uhr" groesse="1em" />{z.text}</li>
										{/each}
										{#each d.hitze as h, j (j)}
											<li class="marke betont"><Symbol name="hitze" groesse="1em" />{h.text}</li>
										{/each}
										{#each d.zutaten as z (z.id)}
											<li class="marke">{zutat_marke(z)}</li>
										{/each}
									</ul>
								{/if}
								{#if foto}
									<img class="schrittfoto" src={schrittbild_adresse(foto)} alt="Foto zu Schritt {i + 1}" loading="lazy" />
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
		</section>
	{:else}
		<!-- ===================== Bearbeiten ===================== -->
		<section class="bildbereich">
			{#if data.rezept.hatBild}
				<button type="button" class="bildwahl" onclick={() => dateifeld?.click()} disabled={laedt}>
					<img src={bildadresse} alt="" />
					<span class="bildwahl-text">{laedt ? 'Einen Moment …' : 'Bild ändern'}</span>
				</button>
				<button type="button" class="textknopf loeschen" onclick={bild_entfernen} disabled={laedt}>Bild entfernen</button>
			{:else}
				<button type="button" class="bildfeld" onclick={() => dateifeld?.click()} disabled={laedt}>
					<Symbol name="foto" groesse="1.6em" />
					<span>{laedt ? 'Einen Moment …' : 'Bild hinzufügen'}</span>
				</button>
			{/if}
			{#if bildfehler}<p class="fehler" role="alert">{bildfehler}</p>{/if}
		</section>

		<form
			id="rezeptformular"
			method="POST"
			action="?/bearbeiten"
			bind:this={rezeptformular}
			use:enhance={() => {
				bearbeiten_fehler = null;
				return async ({ result, update }) => {
					if (result.type === 'success') {
						await update({ reset: false });
						bearbeiten = false;
					} else if (result.type === 'failure') {
						bearbeiten_fehler = String((result.data as { fehler?: string })?.fehler ?? 'Das hat nicht geklappt.');
					} else if (am_netz(result.type === 'error' ? result.error : null)) {
						bearbeiten_fehler = 'Keine Verbindung – die Änderungen sind noch nicht gesichert.';
					} else {
						bearbeiten_fehler = 'Das hat nicht geklappt.';
					}
				};
			}}
		>
			<div class="karte">
				<label class="zeile">
					<span>Name</span>
					<input class="feld" name="titel" type="text" bind:value={titel} maxlength="120" autocomplete="off" />
				</label>
				<div class="zeile">
					<span>Portionen</span>
					<span class="stepper">
						<button type="button" aria-label="Eine Portion weniger" disabled={portionen <= 1} onclick={() => portionen--}><Symbol name="minus" groesse="1.1em" /></button>
						<output aria-live="polite">{portionen}</output>
						<button type="button" aria-label="Eine Portion mehr" disabled={portionen >= 99} onclick={() => portionen++}><Symbol name="plus" groesse="1.1em" /></button>
					</span>
					<input type="hidden" name="portionen" value={portionen} />
				</div>
			</div>
			{#if bearbeiten_fehler}<p class="fehler" role="alert">{bearbeiten_fehler}</p>{/if}
		</form>

		<section>
			<h2>Zutaten</h2>
			{#if data.zutaten.length > 0}
				<ul class="zeilen mit-abstand">
					{#each data.zutaten as z (z.id)}
						<li>
							<Wischzeile
								rechts={{
									beschriftung: 'Löschen',
									vorlesen: `${z.bezeichnung} aus dem Rezept entfernen`,
									zerstoerend: true,
									ausfuehren: () => zutat_entfernen(z.id)
								}}
							>
								<div class="zutat">
									<button type="button" class="minus" aria-label="{z.bezeichnung} entfernen" onclick={() => zutat_entfernen(z.id)}><Symbol name="minus-kreis" gefuellt groesse="26px" /></button>
									<span class="bezeichnung">{z.bezeichnung}</span>
									{#if z.menge !== null}
										<span class="menge">{menge_zeigen(z.menge, z.einheit)}</span>
									{/if}
								</div>
							</Wischzeile>
							<form method="POST" action="?/zutat_entfernen" class="versteckt" bind:this={loeschformulare[z.id]} use:enhance={netz_sicher(`„${z.bezeichnung}“`)}>
								<input type="hidden" name="id" value={z.id} />
							</form>
						</li>
					{/each}
				</ul>
			{/if}
			<Vorschlagsfeld
				aktion="?/zutat_hinzufuegen"
				platzhalter="500 g Mehl"
				beschriftung="Zutat"
				knopf="Zutat hinzufügen"
				bekannte={data.bekannte}
				ausgeschlossen={schon_drin}
				bind:wert={eingabe}
			/>
			{#if form?.fehler}<p class="fehler" role="alert">{form.fehler}</p>{/if}
			<p class="fussnote">
				Menge und Einheit versteht Styr nebenbei: <span class="menge">500 g</span> Mehl,
				<span class="menge">2 Becher</span> Sahne.
			</p>
		</section>

		<section>
			<h2><label for="anleitung">Zubereitung</label></h2>
			<textarea
				id="anleitung"
				name="anleitung"
				form="rezeptformular"
				bind:value={anleitung}
				rows="10"
				placeholder="Mehl, Milch und Eier verrühren, zwanzig Minuten ruhen lassen …"
			></textarea>
			<p class="fussnote">Eine Leerzeile trennt die Schritte.</p>
		</section>

		{#if schritte.length > 0}
			<section>
				<h2>Fotos zu den Schritten</h2>
				<ol class="karte fotoschritte">
					{#each schritte as s, i (i)}
						{@const foto = schrittbild.get(i)}
						<li>
							<span class="nr" aria-hidden="true">{i + 1}</span>
							<span class="fototext">{s.text}</span>
							{#if foto}
								<span class="fotorahmen">
									<button
										type="button"
										class="fotoknopf"
										onclick={() => schrittfoto_waehlen(i)}
										disabled={schrittfoto_laedt !== null}
										aria-label="Foto zu Schritt {i + 1} ersetzen"
									>
										<img src={schrittbild_adresse(foto)} alt="" />
									</button>
									<button
										type="button"
										class="fotoweg"
										onclick={() => schrittfoto_entfernen(i)}
										disabled={schrittfoto_laedt !== null}
										aria-label="Foto zu Schritt {i + 1} entfernen"
									>
										<Symbol name="kreuz" groesse="13px" />
									</button>
								</span>
							{:else}
								<button
									type="button"
									class="fotoknopf leer"
									onclick={() => schrittfoto_waehlen(i)}
									disabled={schrittfoto_laedt !== null}
									aria-label="Foto zu Schritt {i + 1} hinzufügen"
								>
									{#if schrittfoto_laedt === i}…{:else}<Symbol name="foto" groesse="1.3em" />{/if}
								</button>
							{/if}
						</li>
					{/each}
				</ol>
				{#if schrittfoto_fehler}<p class="fehler" role="alert">{schrittfoto_fehler}</p>{/if}
				<p class="fussnote">
					{#if anleitung.trim() !== (data.rezept.anleitung ?? '').trim()}
						Hier steht noch die gesicherte Zubereitung. Neue Schritte bekommen ihr Foto nach „Fertig“.
					{:else}
						Nur wo es hilft – etwa wie der Teig aussehen soll. Beim Umschreiben ziehen die Fotos mit.
					{/if}
				</p>
			</section>
		{/if}

		<div class="karte abstand">
			<button type="button" class="zeile knopfzeile rot" onclick={() => (frage = 'loeschen')}>Rezept löschen</button>
		</div>
		<p class="fussnote">Zutaten, Bild und die Einträge im Essensplan gehen mit.</p>
		<form
			method="POST"
			action="?/loeschen"
			use:enhance={netz_sicher('das Rezept', async ({ result, update }) => {
				if (result.type === 'redirect') {
					geloescht = true;
					bearbeiten = false;
				}
				await update();
			})}
			bind:this={loeschformular}
			hidden
		></form>
	{/if}
</Seite>

<Kochmodus
	offen={kochen}
	rezeptId={data.rezept.id}
	titel={data.rezept.titel}
	zutaten={data.zutaten}
	anleitung={data.rezept.anleitung}
	schrittbilder={data.schrittbilder}
	bild={data.rezept.hatBild ? bildadresse : null}
	ich={data.benutzer
		? { id: data.benutzer.id, name: data.benutzer.anzeigename, farbe: data.benutzer.farbe, bildUrl: data.benutzer.bildUrl }
		: null}
	waage={data.waage}
	onschliessen={() => (kochen = false)}
	onverbrauch={data.im_vorrat
		? () => {
				kochen = false;
				void verbrauch?.oeffnen(true);
			}
		: undefined}
/>
<VerbrauchBlatt
	bind:this={verbrauch}
	rezeptId={data.rezept.id}
	onzu={() => {
		if (von_heute) history.back();
		von_heute = false;
	}}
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
		use:enhance={() => {
			plan_sendet = true;
			plan_fehler = null;
			return async ({ result, update }) => {
				plan_sendet = false;
				if (result.type === 'success') {
					const d = result.data as { geplant: string; eingetragen: number };
					plan_offen = false;
					hinweis_zeigen({
						text:
							`Für ${tag_kurz(d.geplant)} geplant` +
							(d.eingetragen > 0 ? `, ${d.eingetragen} auf der Liste` : '')
					});
					await update({ reset: false, invalidateAll: true });
				} else if (result.type === 'failure') {
					plan_fehler = String((result.data as { fehler?: string })?.fehler ?? 'Das hat nicht geklappt.');
				} else if (am_netz(result.type === 'error' ? result.error : null)) {
					plan_fehler = 'Keine Verbindung – noch nichts geplant.';
				} else {
					plan_fehler = 'Das hat nicht geklappt.';
				}
			};
		}}
	>
		<input type="hidden" name="datum" value={plan_tag ?? ''} />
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
						const v = (e.currentTarget as HTMLInputElement).value;
						if (v) plan_tag = v;
					}}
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
	offen={frage !== null}
	nachricht={frage === 'loeschen'
		? `„${data.rezept.titel}“ mit Zutaten, Bild und Einträgen im Essensplan löschen?`
		: undefined}
	aktionen={frage === 'loeschen'
		? [
				{
					text: 'Rezept löschen',
					zerstoerend: true,
					tun: () => {
						frage = null;
						loeschformular?.requestSubmit();
					}
				}
			]
		: [{ text: 'Änderungen verwerfen', zerstoerend: true, tun: verwerfen }]}
	abbrechen_text={frage === 'loeschen' ? 'Abbrechen' : 'Weiter bearbeiten'}
	onabbrechen={() => (frage = null)}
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

	/* --- Bearbeiten --- */
	.fotoschritte {
		list-style: none;
		padding: 0;
		margin: 0;
	}

	.fotoschritte li {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		padding: var(--raum-2) var(--raum-4);
		min-height: 64px;
	}

	.fotoschritte .nr {
		flex: none;
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		background: var(--akzent-leise);
		color: var(--akzent);
		font-weight: 700;
		font-size: var(--fussnote);
		font-variant-numeric: tabular-nums;
	}

	.fototext {
		flex: 1;
		min-width: 0;
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		display: -webkit-box;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		-webkit-box-orient: vertical;
		overflow: hidden;
	}

	.fotoknopf {
		flex: none;
		width: 56px;
		height: 44px;
		padding: 0;
		border: none;
		border-radius: var(--radius-klein);
		overflow: hidden;
		background: var(--ruhend);
		cursor: pointer;
	}

	.fotoknopf img {
		display: block;
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.fotoknopf.leer {
		display: grid;
		place-items: center;
		background: var(--akzent-leise);
		color: var(--akzent);
	}

	.fotorahmen {
		position: relative;
		flex: none;
		display: flex;
	}

	/* Wie in der Fotoauswahl von iOS: ein kleines × an der Ecke. */
	.fotoweg {
		position: absolute;
		top: -7px;
		right: -7px;
		display: grid;
		place-items: center;
		width: 22px;
		height: 22px;
		padding: 0;
		border: 2px solid var(--flaeche);
		border-radius: 50%;
		background: var(--text-zweit);
		color: var(--flaeche);
		cursor: pointer;
	}

	.fotoweg::after {
		content: '';
		position: absolute;
		inset: -11px;
	}

	.fotoweg:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.fotoknopf:disabled {
		opacity: 0.5;
		cursor: default;
	}

	.bildbereich {
		display: flex;
		flex-direction: column;
		align-items: center;
		gap: var(--raum-1);
	}

	.bildwahl {
		position: relative;
		width: 100%;
		padding: 0;
		border: none;
		background: none;
		cursor: pointer;
		border-radius: var(--radius-gross);
		overflow: hidden;
	}

	.bildwahl img {
		display: block;
		width: 100%;
		aspect-ratio: 3 / 1;
		object-fit: cover;
		filter: brightness(0.7);
	}

	.bildwahl-text {
		position: absolute;
		inset: auto 0 var(--raum-3);
		color: #fff;
		font-weight: 600;
		text-align: center;
	}

	.mit-abstand {
		margin-bottom: var(--raum-3);
	}

	/* Der rote Kreis mit Minus ist das Symbol selbst. Im Raster hat es
	   ringsum 2 px Luft; der negative Rand nimmt sie weg, damit der Kreis
	   22 px misst und links bündig mit dem Text der Karten darüber steht. */
	.zeilen .minus {
		flex: 0 0 auto;
		display: grid;
		place-items: center;
		width: 26px;
		height: 26px;
		margin: -2px;
		padding: 0;
		border: none;
		background: none;
		color: var(--signal-leer-flaeche);
		cursor: pointer;
	}

	.zeilen .minus + .bezeichnung {
		flex: 1;
	}

	textarea {
		width: 100%;
		padding: var(--raum-3) var(--raum-4);
		border: 0.5px solid var(--linie);
		border-radius: var(--radius-gross);
		background: var(--flaeche);
		color: var(--text);
		font: inherit;
		font-size: var(--koerper);
		line-height: 1.5;
		resize: vertical;
	}

	textarea::placeholder {
		color: var(--text-dritt);
	}

	form#rezeptformular {
		margin: var(--raum-5) 0;
	}

	:global(.leistenknopf.fett) {
		font-weight: 600;
	}

	:global(.leistenknopf:disabled) {
		color: var(--text-dritt);
	}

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

	.bildfeld {
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--raum-2);
		width: 100%;
		aspect-ratio: 3 / 1;
		border: 1px dashed var(--linie-stark);
		border-radius: var(--radius-gross);
		background: var(--flaeche);
		color: var(--text-zweit);
		font-size: var(--unterzeile);
		cursor: pointer;
	}

	.bildfeld:active {
		background: var(--flaeche-gedrueckt);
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

	.zeilen li + li .zutat {
		border-top: 0.5px solid var(--linie);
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

	/* --- Bild-Knöpfe --- */
	.textknopf {
		background: none;
		border: none;
		color: var(--akzent);
		font-size: var(--unterzeile);
		cursor: pointer;
		padding: var(--raum-1) var(--raum-4);
		min-height: var(--treffflaeche-eng);
	}

	.textknopf:disabled {
		color: var(--text-dritt);
		cursor: default;
	}

	.textknopf.loeschen {
		color: var(--signal-leer);
	}

	.fussnote {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: var(--raum-2) var(--raum-4) 0;
	}

	.planblatt h3 {
		font-size: var(--fussnote);
		font-weight: 600;
		text-transform: uppercase;
		letter-spacing: 0.04em;
		color: var(--text-zweit);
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

	.karte.abstand {
		margin-top: var(--raum-5);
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

	.feld {
		flex: 1;
		min-width: 0;
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: right;
	}

	.feld:focus {
		outline: none;
	}

	.stepper {
		display: inline-flex;
		align-items: center;
		gap: var(--raum-2);
	}

	.stepper button {
		display: grid;
		place-items: center;
		padding: 0;
		width: 44px;
		height: 32px;
		border: none;
		border-radius: var(--radius);
		background: var(--flaeche-gedrueckt);
		color: var(--text);
		font-size: 1.2em;
		cursor: pointer;
	}

	.stepper button:disabled {
		color: var(--text-dritt);
		cursor: default;
	}

	.stepper output {
		min-width: 2ch;
		text-align: center;
		font-variant-numeric: tabular-nums;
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

	.rot {
		color: var(--signal-leer);
	}

	.fehler {
		color: var(--signal-leer);
		font-size: var(--unterzeile);
		padding: var(--raum-2) var(--raum-4) 0;
	}
</style>
