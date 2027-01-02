<script lang="ts">
	import { statusmeldung } from '#lib/statusmeldung';
	import { onMount } from 'svelte';
	import { flip } from 'svelte/animate';
	import { fade } from 'svelte/transition';
	import { Abhaken } from '#lib/abhaken.svelte';
	import { enhance } from '$app/forms';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import { gilt_fuer, laden_abtrennen, laeden, laden_von } from '#lib/laeden';
	import { live_verbinden } from '#lib/live';
	import { cookie_pfad } from '#lib/pfad';
	import { menge_genau, menge_zeigen } from '#lib/menge';
	import { kategorie_name, kategorie_rang, kategorien } from '#lib/kategorien';
	import { langer_druck } from '#lib/druck';
	import { NEU, absenden, ergebnis_setzen, netz_sicher, neu_laden } from '#lib/netz';
	import { senden_oder_merken, wartet_auf } from '#lib/warteschlange.svelte';
	import { geloescht_melden, zuruecknehmen } from '#lib/rueckgaengig';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import Aktionsblatt from '#lib/components/Aktionsblatt.svelte';
	import Kontextmenue, { type Auswahl, type Eintrag } from '#lib/components/Kontextmenue.svelte';
	import Formblatt from '#lib/components/Formblatt.svelte';
	import Eingabedialog from '#lib/components/Eingabedialog.svelte';
	import { eingabe_zerlegen } from '#lib/eingabe';
	import Seite from '#lib/components/Seite.svelte';
	import Seitenkopf from '#lib/components/Seitenkopf.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import Vorschlagsfeld from '#lib/components/Vorschlagsfeld.svelte';
	import Wischzeile from '#lib/components/Wischzeile.svelte';
	import type { PageData, ActionData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	/* Live-Abgleich (2026-12-04): Was jemand zu Hause einträgt oder im
	   Laden abhakt, erscheint hier ohne Ziehen. lib/live.ts. */
	onMount(() => live_verbinden('liste'));
	// Kam die Wahl über die Adresse (Erinnerung am Laden), gilt sie ab
	// jetzt auch auf diesem Gerät.
	onMount(() => {
		if (page.url.searchParams.has('laden')) filter_setzen(filter);
	});

	let eingabe = $state('');
	/**
	 * Die Wischgeste und der Knopf dahinter senden dasselbe versteckte
	 * Formular ab wie ein gewöhnlicher Klick – die Serveraktion bleibt
	 * unverändert, und ohne JavaScript fehlt schlicht die Geste, nicht
	 * die Funktion.
	 */
	let loeschformulare: Record<string, HTMLFormElement | undefined> = $state({});
	// Ein wartender Haken der Zeile geht nicht mehr hinaus (styr-intern #9).
	const entfernen = (id: string) => {
		abhaken.vergessen(id);
		loeschformulare[id]?.requestSubmit();
	};

	/* --- Abhaken wie in Erinnerungen (2026-12-05) ------------------
	   Der Haken steht sofort, die Zeile wartet kurz an ihrer Stelle
	   und rutscht dann in den Wagen (lib/abhaken.svelte.ts). Ohne
	   JavaScript bleibt das Formular ein gewöhnliches Umschalten. */
	const name_von = (id: string) => data.posten.find((p) => p.id === id)?.bezeichnung ?? 'Das';
	// Ohne Netz merkt sich das Gerät den Haken und schickt ihn später
	// (lib/warteschlange.svelte.ts). `vom_server` zeigt bis dahin den
	// gemerkten Wunsch, damit der Haken nicht zurückspringt.
	const abhaken = new Abhaken((id, ziel) =>
		senden_oder_merken({ pfad: '/liste', aktion: 'umschalten', id, felder: { ziel: ziel ? 'ja' : 'nein' } })
	);
	type Zeile = (typeof data.posten)[number];
	/** Der Stand des Servers – oder der gemerkte Haken, der noch wartet. */
	const vom_server = (p: { id: string; erledigt: boolean }) => {
		const ziel = wartet_auf('/liste', p.id);
		return ziel === undefined ? p.erledigt : ziel === 'ja';
	};
	const im_wagen = (p: Zeile) => abhaken.platz(p.id, vom_server(p));
	const abgehakt = (p: Zeile) => abhaken.ist(p.id, vom_server(p));
	/**
	 * Name der Zeile für VoiceOver und Sprachsteuerung: erst, was zu sehen
	 * ist („Zwiebeln 3“, mit Ladenmarke), dann die Handlung. WCAG 2.5.3
	 * „Label in Name“ – wer „Tippe auf Zwiebeln 3“ sagt, trifft die Zeile
	 * (#UX-2, vorher nur „Zwiebeln abhaken“).
	 */
	function zeilenname(p: Zeile, mit_laden: boolean) {
		const sichtbar = [
			p.bezeichnung,
			mit_laden && p.laden && p.laden !== filter ? laden_von(p.laden)?.name : null,
			p.menge !== null ? menge_zeigen(p.menge, p.einheit) : null
		]
			.filter(Boolean)
			.join(' ');
		return abgehakt(p) ? `${sichtbar} zurück auf die Liste` : `${sichtbar} abhaken`;
	}
	function abhaken_tippen(e: SubmitEvent, p: Zeile) {
		e.preventDefault();
		folge ??= data.posten.map((x) => x.id);
		abhaken.tippen(p.id, vom_server(p));
	}
	/**
	 * Solange Abgehaktes an seiner Stelle wartet, bleibt auch die Reihenfolge:
	 * Der Server stellt Erledigtes nach hinten. Neues kommt so lange ans Ende.
	 */
	let folge = $state.raw<string[] | null>(null);
	$effect(() => {
		if (!abhaken.haelt) folge = null;
	});
	const geordnet = $derived.by(() => {
		if (!folge) return data.posten;
		const rang = new Map(folge.map((id, i) => [id, i]));
		return data.posten.toSorted((a, b) => (rang.get(a.id) ?? rang.size) - (rang.get(b.id) ?? rang.size));
	});
	onMount(() => {
		// Geht Styr in den Hintergrund, wird nicht mehr gewartet.
		const weg = () =>
			document.visibilityState === 'hidden' &&
			abhaken.alles_senden((id) => {
				const p = data.posten.find((x) => x.id === id);
				return p ? vom_server(p) : false;
			});
		document.addEventListener('visibilitychange', weg);
		return () => document.removeEventListener('visibilitychange', weg);
	});
	/* Bewegung nur, wenn sie erwünscht ist (motion.md). */
	const ruhig = () =>
		typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;
	const dauer = () => (ruhig() ? 0 : 220);

	/* --- Läden (2026-12-04): "Alle · EDEKA · ALDI" ------------------
	   Was keinem Laden zugeordnet ist, steht überall. Der Filter steht
	   in der Adresse (/liste?laden=aldi), damit die Erinnerung am Laden
	   direkt auf den richtigen Zettel zeigen kann. Gefiltert wird nur
	   in der Ansicht – die Daten bleiben vollständig.
	   Seit 2026-12-06 merkt sich jedes Gerät die Wahl (Cookie
	   `styr_laden`, vom Server gelesen); die Adresse geht vor. */
	// Nur der Startwert kommt vom Server, danach führt die Seite.
	// svelte-ignore state_referenced_locally
	let filter = $state<string | null>(
		laden_von(page.url.searchParams.get('laden'))?.schluessel ?? data.laden_gemerkt ?? null
	);

	function filter_setzen(schluessel: string | null) {
		filter = schluessel;
		const url = new URL(page.url.href);
		if (schluessel) url.searchParams.set('laden', schluessel);
		else url.searchParams.delete('laden');
		replaceState(url, {});
		const sicher = location.protocol === 'https:' ? '; secure' : '';
		document.cookie = `styr_laden=${schluessel ?? ''}; path=${cookie_pfad('/liste')}; max-age=${schluessel ? 31536000 : 0}; samesite=lax${sicher}`;
	}

	const alle_offen = $derived(geordnet.filter((p) => !im_wagen(p)));
	const offen = $derived(alle_offen.filter((p) => gilt_fuer(p.laden, filter)));
	const anderswo = $derived(alle_offen.filter((p) => !gilt_fuer(p.laden, filter)));
	/* Seit 2026-12-06 immer da, sobald etwas offen ist, mit der Zahl je
	   Laden – vorher erschien er erst nach der ersten Zuordnung, und
	   niemand fand heraus, wie. */
	const ladenwahl = $derived(alle_offen.length > 0 || filter !== null);
	const zahl_fuer = (schluessel: string | null) =>
		alle_offen.filter((p) => gilt_fuer(p.laden, schluessel)).length;
	/* Im Laden zuerst, was es nur dort gibt – das vergisst man sonst. */
	const nur_hier = $derived(filter ? offen.filter((p) => p.laden === filter) : []);
	const anderswo_bei = $derived(
		[...new Set(anderswo.map((p) => laden_von(p.laden)?.name).filter(Boolean))].join(' und ')
	);
	const erledigt = $derived(geordnet.filter((p) => im_wagen(p)));
	const ist_leer = $derived(data.posten.length === 0);

	/** Startvorschläge, solange Styr noch nichts kennt. */
	const start = ['Milch', 'Brot', 'Eier', 'Butter', 'Kaffee', 'Spülmittel'];
	const vorschlaege = $derived(
		data.ist_neu ? start.map((name) => ({ name, einheit: null })) : data.vorschlaege
	);

	/* --- Bald wieder dran (2026-12-04) -----------------------------
	   Was im festen Takt gekauft wird und dessen Takt bald um ist
	   (lib/server/rhythmus.ts). Tippen trägt es mit der Menge vom
	   letzten Mal ein, langes Drücken bietet „Diesmal nicht“. Im
	   Ladenfilter nur, was es dort gibt. */
	const dran = $derived(data.dran.filter((d) => gilt_fuer(d.laden, filter)));
	type Dran = (typeof data.dran)[number];
	let dran_menue = $state<{ d: Dran; anker: DOMRect } | null>(null);
	const tage = (n: number) => (n === 1 ? '1 Tag' : `${n} Tagen`);
	const dran_eintraege = $derived.by((): Eintrag[] => {
		if (!dran_menue) return [];
		const d = dran_menue.d;
		return [
			{
				text: 'Auf die Liste',
				wert: d.eingabe !== d.name ? d.eingabe.slice(0, -d.name.length).trim() : undefined,
				tun: () => {
					dran_menue = null;
					void absenden('hinzufuegen', { eingabe: d.eingabe }, `„${d.name}“`, '', { neu: true });
				}
			},
			{
				text: 'Diesmal nicht',
				tun: async () => {
					dran_menue = null;
					if (await absenden('pausieren', { lebensmittel: d.lebensmittelId }, `„${d.name}“`)) {
						hinweis_zeigen({ text: `Vorschlag „${d.name}“ kommt in ${tage(d.rhythmus)} wieder` });
					}
				}
			}
		];
	});
	/* Auf der leeren Seite gehen die fälligen Sachen den zuletzt
	   gebrauchten vor. */
	const leer_chips = $derived(
		dran.length > 0
			? dran.map((d) => ({ name: d.name, eingabe: d.eingabe }))
			: vorschlaege.map((v) => ({ name: v.name, eingabe: v.name }))
	);

	/* --- Was die Seite selbst von der Eingabe wissen muss ---------- */

	const zerlegt = $derived(eingabe_zerlegen(laden_abtrennen(eingabe).rest));

	/* Was schon auf der Liste steht, schlaegt das Feld nicht vor –
	   sonst bekaeme man mit einem Griff die zweite Zeile desselben
	   Dings. */
	const auf_liste = $derived(new Set(data.posten.map((p) => p.bezeichnung.toLowerCase())));

	/* Genau dieses Ding steht schon offen auf der Liste. Dann ist der
	   Hinweis nuetzlicher als ein Vorschlag. */
	const schon_drauf = $derived(
		zerlegt.name.trim().length > 1
			? alle_offen.find((p) => p.bezeichnung.toLowerCase() === zerlegt.name.trim().toLowerCase())
			: undefined
	);

	const gruppen = $derived(
		Object.entries(
			offen.filter((p) => !nur_hier.includes(p)).reduce<Record<string, typeof offen>>((acc, p) => {
				(acc[p.kategorie] ??= []).push(p);
				return acc;
			}, {})
		).sort(([a], [b]) => kategorie_rang(a) - kategorie_rang(b))
	);
	/* „Nur bei ALDI“ als eigener Abschnitt vor den Kategorien. */
	const abschnitte = $derived<[string, typeof offen][]>(
		nur_hier.length > 0 ? [[`nur:${filter}`, nur_hier], ...gruppen] : gruppen
	);
	const abschnitt_titel = (schluessel: string) =>
		schluessel.startsWith('nur:')
			? `Nur bei ${laden_von(schluessel.slice(4))?.name}`
			: kategorie_name(schluessel);


	/* --- Kontextmenü (2026-12-04): langer Druck, am Mac Rechtsklick ---
	   Erledigt den offenen Punkt "Kategorie und Einheit an der Zeile
	   ändern". Alles darin geht auch anders: Löschen per Wisch, Menge
	   durch Löschen und neu Eintragen – context-menus.md verlangt das. */

	type Posten = (typeof data.posten)[number];
	let menue = $state<{
		posten: Posten;
		anker: DOMRect;
		ansicht: 'haupt' | 'kategorie';
	} | null>(null);
	let mengendialog = $state<Posten | null>(null);

	const menue_oeffnen = (posten: Posten, anker: DOMRect) =>
		(menue = { posten, anker, ansicht: 'haupt' });
	const menue_zu = () => (menue = null);

	const eintraege = $derived.by((): Eintrag[] => {
		if (!menue) return [];
		const p = menue.posten;
		if (menue.ansicht === 'kategorie') {
			return kategorien.map((k) => ({
				text: k.name,
				haken: k.schluessel === p.kategorie,
				tun: () => {
					menue_zu();
					if (k.schluessel !== p.kategorie) {
						void absenden(
							'kategorie',
							{ id: p.id, kategorie: k.schluessel },
							`„${p.bezeichnung}“`
						);
					}
				}
			}));
		}
		const liste: Eintrag[] = [
			{
				text: 'Menge ändern',
				wert: menge_zeigen(p.menge, p.einheit) || undefined,
				tun: () => {
					menue_zu();
					mengendialog = p;
				}
			}
		];
		// Ein freier Text ("Geschenkpapier") hängt an keinem Lebensmittel
		// und hat deshalb keine Kategorie, die man umhängen könnte.
		if (p.lebensmittelId) {
			liste.push({
				text: 'Kategorie',
				wert: kategorie_name(p.kategorie),
				tun: () => menue && (menue.ansicht = 'kategorie')
			});
		}
		liste.push({
			text: 'Löschen',
			zerstoerend: true,
			tun: () => {
				menue_zu();
				entfernen(p.id);
			}
		});
		return liste;
	});

	/* Laden mit einem Tipp (2026-12-06) statt Untermenü. Gilt für das
	   Lebensmittel; ein freier Text hat keins und deshalb keinen Laden. */
	const ladenauswahl = $derived.by((): Auswahl | undefined => {
		if (!menue || menue.ansicht !== 'haupt' || !menue.posten.lebensmittelId) return undefined;
		const p = menue.posten;
		return {
			frage: 'Wo gibt es das?',
			optionen: [{ schluessel: null, name: 'Überall' }, ...laeden].map((l) => ({
				text: l.name,
				an: (p.laden ?? null) === l.schluessel,
				tun: () => {
					menue_zu();
					if ((p.laden ?? null) !== l.schluessel) {
						void absenden('laden', { id: p.id, laden: l.schluessel ?? '' }, `„${p.bezeichnung}“`);
					}
				}
			}))
		};
	});

	/* --- Läden zuordnen (2026-12-06) ------------------------------
	   Ein Blatt mit allem, was offen auf der Liste steht, je Zeile
	   „Überall · EDEKA · ALDI“. Einmal aufräumen, danach sitzt es, weil
	   der Laden am Lebensmittel hängt. Gesendet wird erst bei „Fertig“. */
	let zuordnen_offen = $state(false);
	let zuordnen_sendet = $state(false);
	let zuordnung = $state<Record<string, string | null>>({});
	const zuordenbar = $derived(
		[...new Map(alle_offen.filter((p) => p.lebensmittelId).map((p) => [p.lebensmittelId!, p])).values()].sort(
			(a, b) => kategorie_rang(a.kategorie) - kategorie_rang(b.kategorie) || a.bezeichnung.localeCompare(b.bezeichnung, 'de')
		)
	);

	function zuordnen_oeffnen() {
		zuordnung = Object.fromEntries(zuordenbar.map((p) => [p.lebensmittelId!, p.laden ?? null]));
		zuordnen_offen = true;
	}

	async function zuordnen_sichern() {
		const geaendert = Object.fromEntries(
			zuordenbar
				.filter((p) => (zuordnung[p.lebensmittelId!] ?? null) !== (p.laden ?? null))
				.map((p) => [p.lebensmittelId!, zuordnung[p.lebensmittelId!] ?? ''])
		);
		const n = Object.keys(geaendert).length;
		if (n === 0) return void (zuordnen_offen = false);
		if (zuordnen_sendet) return;
		zuordnen_sendet = true;
		const da = await absenden('laeden', { zuordnung: JSON.stringify(geaendert) }, 'die Läden');
		zuordnen_sendet = false;
		// Hat es nicht geklappt, bleibt das Blatt mit allem, was gewählt ist.
		if (!da) return;
		zuordnen_offen = false;
		hinweis_zeigen({ text: n === 1 ? '1 Laden zugeordnet' : `${n} Läden zugeordnet` });
	}

	/* --- Einräumen (2026-12-04): Eingekauftes auf den Vorrat buchen ---
	   Führt der Vorrat nichts davon, bleibt "Aufräumen" ein Griff ohne
	   Rückfrage wie bisher. Sonst fragt ein Aktionsblatt, ob aufgefüllt
	   oder nur weggeräumt werden soll. lib/server/einraeumen.ts. */

	let aufraeum_formular: HTMLFormElement | undefined = $state();
	let einraeum_formular: HTMLFormElement | undefined = $state();
	let frage_einraeumen = $state(false);

	const sachen = (n: number) => (n === 1 ? '1 Sache' : `${n} Sachen`);

	/** Was gerade im Wagen zu sehen ist, und nur das wird weggeräumt: Vielleicht hakt in diesem Moment noch jemand etwas ab. */
	const gesehen = $derived(erledigt.map((p) => p.id).join(','));

	const eingeraeumt_melden = netz_sicher('der Wagen', async (eingang) => {
		const { result } = eingang;
		await ergebnis_setzen(eingang);
		if (result.type !== 'success' || !result.data) return;
		const { geloescht, buchungen, eingeraeumt } = result.data as {
			geloescht: unknown[];
			buchungen: unknown[];
			eingeraeumt: number;
		};
		const rest = geloescht.length - eingeraeumt;
		// Waren beide zugleich dran, hat es der andere schon weggeräumt.
		if (geloescht.length > 0)
			hinweis_zeigen({
				text:
					`${sachen(eingeraeumt)} in den Vorrat geräumt` +
					(rest > 0 ? `, ${rest} nur weggeräumt` : ''),
				rueckgaengig: zuruecknehmen('einraeumen_zurueck', { zeilen: JSON.stringify(geloescht), buchungen: JSON.stringify(buchungen) }, 'der Wagen', '/liste')
			});
		await neu_laden();
	});

	function aufraeumen_tippen(e: MouseEvent) {
		if (data.einraeumbar === 0) return; // gewöhnliches Absenden
		e.preventDefault();
		frage_einraeumen = true;
	}

	function menge_sichern(wert: string) {
		const p = mengendialog;
		mengendialog = null;
		if (p) void absenden('menge', { id: p.id, menge: wert }, `„${p.bezeichnung}“`);
	}
</script>

<svelte:head><title>Einkaufsliste – Styr</title></svelte:head>

<Seite>
	<!-- Die Zählung erscheint nur, wenn es etwas zu zählen gibt. Vorher
	     stand hier "Nichts offen" über einem Feld, das zehn Zeilen
	     tiefer "Die Liste ist leer" sagte – dieselbe Aussage zweimal. -->
	<Seitenkopf
		titel="Einkaufsliste"
		unterzeile={offen.length > 0
			? `${sachen(offen.length)} ${filter ? `für ${laden_von(filter)?.name}` : 'offen'}`
			: undefined}
	/>

	<div class="feldbereich">
		<Vorschlagsfeld
			aktion="?/hinzufuegen"
			platzhalter="Was fehlt?"
			beschriftung="Was fehlt?"
			bekannte={data.bekannte}
			ausgeschlossen={auf_liste}
			bind:wert={eingabe}
		/>
	</div>

	{#if form?.fehler}
		<p class="fehler" role="alert">{form.fehler}</p>
	{:else if form?.laden_gemerkt}
		<p class="schon-drauf" use:statusmeldung>
			{form.laden_gemerkt.name} gibt es ab jetzt nur bei {laden_von(form.laden_gemerkt.laden)?.name}.
		</p>
	{:else if schon_drauf}
		<p class="schon-drauf" use:statusmeldung>{schon_drauf.bezeichnung} steht schon auf der Liste.</p>
	{/if}

	{#if dran.length > 0 && !ist_leer}
		<section class="dran" aria-labelledby="dran-titel">
			<h2 id="dran-titel">Bald wieder dran</h2>
			<ul class="chips dran-chips">
				{#each dran as d (d.lebensmittelId)}
					<li use:langer_druck={(r) => (dran_menue = { d, anker: r })}>
						<form method="POST" action="?/hinzufuegen" use:enhance={netz_sicher(`„${d.name}“`, undefined, NEU)}>
							<input type="hidden" name="eingabe" value={d.eingabe} />
							<button type="submit" aria-label="{d.name} auf die Liste, meist alle {d.rhythmus} Tage gekauft">
								<span class="chip-plus"><Symbol name="plus" groesse="14px" /></span>
								{d.name}
							</button>
						</form>
					</li>
				{/each}
			</ul>
		</section>
	{/if}

	{#if ladenwahl && !ist_leer}
		<div class="ladenkopf">
			<div class="segmente ladenwahl" role="radiogroup" aria-label="Laden">
				{#each [{ schluessel: null, name: 'Alle' }, ...laeden] as l (l.name)}
					<button
						type="button"
						role="radio"
						aria-checked={filter === l.schluessel}
						class:an={filter === l.schluessel}
						onclick={() => filter_setzen(l.schluessel)}
					>
						{l.name}
						<span class="zahl">{zahl_fuer(l.schluessel)}</span>
					</button>
				{/each}
			</div>
			{#if zuordenbar.length > 0}
				<button type="button" class="textknopf treffziel zuordnen" onclick={zuordnen_oeffnen}>Zuordnen</button>
			{/if}
		</div>
	{/if}

	{#if ist_leer}
		<!-- Nimmt den verbleibenden Raum ein und sitzt darin mittig,
		     statt oben zu kleben und darunter eine leere Fläche zu
		     lassen. -->
		<div class="leer">
			<Symbol name="liste" groesse="2.4em" />
			<p class="leer-titel">Noch nichts auf der Liste</p>

			{#if leer_chips.length > 0}
				<p class="leer-text">
					{dran.length > 0 ? 'Bald wieder dran:' : data.ist_neu ? 'Zum Anfangen:' : 'Zuletzt gebraucht:'}
				</p>
				<ul class="chips">
					{#each leer_chips as v (v.name)}
						<li>
							<form method="POST" action="?/hinzufuegen" use:enhance={netz_sicher(`„${v.name}“`, undefined, NEU)}>
								<input type="hidden" name="eingabe" value={v.eingabe} />
								<button type="submit">
									<span class="chip-plus"><Symbol name="plus" groesse="14px" /></span>
									{v.name}
								</button>
							</form>
						</li>
					{/each}
				</ul>
			{/if}

			<p class="leer-fuss">
				Mengen versteht Styr nebenbei: <span class="menge">2 Liter</span> Milch,
				<span class="menge">500 g</span> Mehl.
			</p>
		</div>
	{/if}

	{#each abschnitte as [schluessel, posten] (schluessel)}
		<section>
			<h2>{abschnitt_titel(schluessel)}</h2>
			<ul class="zeilen" class:gleitet={abhaken.gleitet}>
				{#each posten as p (p.id)}
					<li
						use:langer_druck={(r) => menue_oeffnen(p, r)}
						animate:flip={{ duration: dauer() }}
						in:fade={{ duration: dauer() }}
						out:fade={{ duration: dauer() / 2 }}
					>
						<Wischzeile
							rechts={{
								beschriftung: 'Löschen',
								vorlesen: `${p.bezeichnung} löschen`,
								zerstoerend: true,
								ausfuehren: () => entfernen(p.id)
							}}
						>
							<form
								method="POST"
								action="?/umschalten"
								onsubmit={(e) => abhaken_tippen(e, p)}
								class="abhaken"
								class:wartet={abgehakt(p)}
							>
								<input type="hidden" name="id" value={p.id} />
								<button
									type="submit"
									class="trennt"
									aria-label={zeilenname(p, true)}
									aria-pressed={abgehakt(p)}
								>
									<span class="kaestchen" class:voll={abgehakt(p)} aria-hidden="true">
										{#if abgehakt(p)}{@render haken()}{/if}
									</span>
									<span class="bezeichnung" class:durchgestrichen={abgehakt(p)}>{p.bezeichnung}</span>
									{#if p.laden && p.laden !== filter}
										<span class="ladenmarke">{laden_von(p.laden)?.name}</span>
									{/if}
									{#if p.menge !== null}
										<span class="menge">{menge_zeigen(p.menge, p.einheit)}</span>
									{/if}
								</button>
							</form>
						</Wischzeile>

						<form
							method="POST"
							action="?/entfernen"
							class="versteckt"
							bind:this={loeschformulare[p.id]}
							use:enhance={geloescht_melden(`„${p.bezeichnung}“ gelöscht`, `„${p.bezeichnung}“`)}
						>
							<input type="hidden" name="id" value={p.id} />
						</form>
					</li>
				{/each}
			</ul>
		</section>
	{/each}

	{#if anderswo.length > 0}
		<p class="anderswo">
			{#if offen.length === 0}
				Für {laden_von(filter)?.name} ist nichts offen, {sachen(anderswo.length)} gibt es nur bei {anderswo_bei}.
			{:else}
				Dazu {sachen(anderswo.length)} nur bei {anderswo_bei}.
			{/if}
			<button type="button" class="textknopf treffziel" onclick={() => filter_setzen(null)}>Alle zeigen</button>
		</p>
	{/if}

	{#if erledigt.length > 0}
		<section>
			<div class="erledigt-kopf">
				<h2>Im Wagen</h2>
				<form
					method="POST"
					action="?/aufraeumen"
					bind:this={aufraeum_formular}
					use:enhance={geloescht_melden(
						// Gezählt wird, was der Server weggeräumt hat – nicht, was beim
						// Aufbau des Abschnitts im Wagen lag (styr-intern #7).
						(n) => (n === 1 ? '1 Sache aus dem Wagen weggeräumt' : `${n} Sachen aus dem Wagen weggeräumt`),
						'der Wagen'
					)}
				>
					<input type="hidden" name="gesehen" value={gesehen} />
					<button type="submit" class="textknopf treffziel" onclick={aufraeumen_tippen}>Aufräumen</button>
				</form>
				<form
					method="POST"
					action="?/einraeumen"
					class="versteckt"
					bind:this={einraeum_formular}
					use:enhance={eingeraeumt_melden}
				>
					<input type="hidden" name="gesehen" value={gesehen} />
				</form>
			</div>
			<ul class="zeilen" class:gleitet={abhaken.gleitet}>
				{#each erledigt as p (p.id)}
					<li
						use:langer_druck={(r) => menue_oeffnen(p, r)}
						animate:flip={{ duration: dauer() }}
						in:fade={{ duration: dauer() }}
						out:fade={{ duration: dauer() / 2 }}
					>
						<Wischzeile
							rechts={{
								beschriftung: 'Löschen',
								vorlesen: `${p.bezeichnung} löschen`,
								zerstoerend: true,
								ausfuehren: () => entfernen(p.id)
							}}
						>
							<form
								method="POST"
								action="?/umschalten"
								onsubmit={(e) => abhaken_tippen(e, p)}
								class="abhaken"
							>
								<input type="hidden" name="id" value={p.id} />
								<button
									type="submit"
									class="trennt"
									aria-label={zeilenname(p, false)}
									aria-pressed={abgehakt(p)}
								>
									<span class="kaestchen" class:voll={abgehakt(p)} aria-hidden="true">
										{#if abgehakt(p)}{@render haken()}{/if}
									</span>
									<span class="bezeichnung" class:durchgestrichen={abgehakt(p)}>{p.bezeichnung}</span>
									{#if p.menge !== null}
										<span class="menge" class:gedaempft={abgehakt(p)}>{menge_zeigen(p.menge, p.einheit)}</span>
									{/if}
								</button>
							</form>
						</Wischzeile>

						<form
							method="POST"
							action="?/entfernen"
							class="versteckt"
							bind:this={loeschformulare[p.id]}
							use:enhance={geloescht_melden(`„${p.bezeichnung}“ gelöscht`, `„${p.bezeichnung}“`)}
						>
							<input type="hidden" name="id" value={p.id} />
						</form>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
</Seite>

{#snippet haken()}
	<Symbol name="haken" groesse="16px" />
{/snippet}

<Kontextmenue
	offen={menue !== null}
	anker={menue?.anker ?? null}
	titel={menue?.ansicht === 'kategorie'
		? `Kategorie für „${menue.posten.bezeichnung}“`
		: menue?.posten.bezeichnung}
	{eintraege}
	auswahl={ladenauswahl}
	onschliessen={menue_zu}
/>

<Formblatt fragt offen={zuordnen_offen} titel="Läden" klein onschliessen={() => (zuordnen_offen = false)}>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="button" class="kopfknopf fett" disabled={zuordnen_sendet} onclick={zuordnen_sichern}>Fertig</button>
	{/snippet}

	<p class="zuordnen-text">
		Was es überall gibt, bleibt bei „Überall“. Die Wahl gilt auch beim nächsten Mal.
	</p>
	<ul class="zuordnen-liste">
		{#each zuordenbar as p (p.lebensmittelId)}
			<li>
				<span class="zuordnen-name">{p.bezeichnung}</span>
				<div class="segmente mini" role="radiogroup" aria-label="Laden für {p.bezeichnung}">
					{#each [{ schluessel: null, name: 'Überall' }, ...laeden] as l (l.name)}
						<button
							type="button"
							role="radio"
							aria-checked={(zuordnung[p.lebensmittelId!] ?? null) === l.schluessel}
							class:an={(zuordnung[p.lebensmittelId!] ?? null) === l.schluessel}
							class:ueberall={l.schluessel === null}
							onclick={() => (zuordnung[p.lebensmittelId!] = l.schluessel)}
						>
							{l.name}
						</button>
					{/each}
				</div>
			</li>
		{/each}
	</ul>
</Formblatt>

<Kontextmenue
	offen={dran_menue !== null}
	anker={dran_menue?.anker ?? null}
	titel={dran_menue
		? `${dran_menue.d.name} · meist alle ${dran_menue.d.rhythmus} Tage, zuletzt vor ${tage(dran_menue.d.seit)}`
		: undefined}
	eintraege={dran_eintraege}
	onschliessen={() => (dran_menue = null)}
/>

<Aktionsblatt
	offen={frage_einraeumen}
	nachricht={data.einraeumbar === erledigt.length
		? 'Der Vorrat führt alles im Wagen. Dort auffüllen?'
		: `Der Vorrat führt ${data.einraeumbar} der ${erledigt.length} Sachen im Wagen. Dort auffüllen?`}
	aktionen={[
		{
			text: 'In den Vorrat einräumen',
			tun: () => {
				frage_einraeumen = false;
				einraeum_formular?.requestSubmit();
			}
		},
		{
			text: 'Nur wegräumen',
			tun: () => {
				frage_einraeumen = false;
				aufraeum_formular?.requestSubmit();
			}
		}
	]}
	onabbrechen={() => (frage_einraeumen = false)}
/>

<Eingabedialog
	offen={mengendialog !== null}
	titel="Menge für „{mengendialog?.bezeichnung ?? ''}“"
	text="Zum Beispiel 500 g, 2 oder 3 Kisten. Leer heißt: ohne Menge."
	wert={mengendialog ? menge_genau(mengendialog.menge, mengendialog.einheit) : ''}
	platzhalter="500 g"
	onsichern={menge_sichern}
	onschliessen={() => (mengendialog = null)}
/>

<style>
	/* Das Eingabefeld samt Vorschlagsliste steckt in
	   Vorschlagsfeld.svelte – hier bleibt nur der Abstand darunter. */
	.feldbereich {
		margin-bottom: var(--raum-5);
	}

	.fehler {
		color: var(--schwere-kritisch);
		font-size: var(--unterzeile);
		margin: calc(var(--raum-4) * -1) 0 var(--raum-4);
	}

	.schon-drauf {
		color: var(--text-zweit);
		font-size: var(--unterzeile);
		margin: calc(var(--raum-4) * -1) 0 var(--raum-4);
		padding-left: var(--raum-4);
	}

	/* --- Gruppen und Zeilen --- */
	section {
		margin-bottom: var(--raum-5);
	}

	h2 {
		font-size: var(--kopfzeile);
		font-weight: 600;
		line-height: 1.3;
		color: var(--text);
		padding: 2px var(--raum-4) var(--raum-2);
	}

	.zeilen {
		list-style: none;
		margin: 0;
		padding: 0;
		background: var(--flaeche);
		border-radius: var(--radius);
		overflow: hidden;
	}

	/* Die Linie beginnt beim Namen, nicht unter dem Kreis. */
	.abhaken button {
		--trenner-links: calc(var(--raum-4) + 22px + var(--raum-3));
	}

	.zeilen li {
		-webkit-touch-callout: none;
		-webkit-user-select: none;
		user-select: none;
	}

	.abhaken button {
		display: flex;
		flex-wrap: wrap;
		overflow-wrap: anywhere;
		align-items: center;
		gap: var(--raum-3);
		width: 100%;
		min-height: var(--zeile);
		padding: var(--raum-3) var(--raum-4);
		background: none;
		border: none;
		text-align: left;
		cursor: pointer;
		color: var(--text);
	}

	.abhaken button:active {
		background: var(--flaeche-gedrueckt);
	}

	.kaestchen {
		flex: 0 0 auto;
		display: grid;
		place-items: center;
		width: 22px;
		height: 22px;
		border-radius: var(--radius-rund);
		border: 1.8px solid var(--linie-stark);
	}

	.kaestchen.voll {
		border-color: var(--akzent);
		background: var(--akzent);
		color: var(--text-auf-akzent);
	}

	/* Der Haken springt kurz auf, wie in Erinnerungen. */
	@media (prefers-reduced-motion: no-preference) {
		.kaestchen.voll {
			animation: haken-auf 0.26s cubic-bezier(0.3, 1.6, 0.5, 1);
		}
	}
	@keyframes haken-auf {
		from {
			transform: scale(0.6);
		}
	}

	/* Die Zeilen rücken gerade auf: Lieber kein Haken als der falsche. */
	.gleitet .abhaken {
		pointer-events: none;
	}

	/* Abgehakt, aber noch an der alten Stelle (lib/abhaken.svelte.ts). */
	.abhaken.wartet {
		background: var(--akzent-leise);
		transition: background 0.2s ease-out;
	}

	.bezeichnung {
		flex: 1 1 4em;
		hyphens: auto;
		min-width: 0;
		font-size: var(--koerper);
	}

	.durchgestrichen {
		text-decoration: line-through;
		color: var(--text-zweit);
	}

	.menge {
		margin-left: auto;
		max-width: 100%;
		font-size: var(--unterzeile);
		color: var(--text-zweit);
	}

	.menge.gedaempft {
		color: var(--text-dritt);
	}

	/* --- Läden --- */
	.ladenkopf {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--raum-3);
		margin: calc(var(--raum-2) * -1) 0 var(--raum-5);
	}

	.ladenkopf .zuordnen {
		flex: none;
		margin-left: auto;
	}

	/* Form und Gleiten in app.css (`.segmente`). Alle Felder sind so breit wie das
	   längste. Passt das nicht neben „Zuordnen“, rückt das darunter. */
	.ladenwahl {
		flex: 1 1 max-content;
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
	}

	/* Bei großer Schrift rutscht die Zahl unter den Namen. */
	.ladenwahl button {
		flex-wrap: wrap;
		gap: 0 0.35em;
		padding: 2px 6px;
		font-size: min(var(--unterzeile), 24px);
		overflow-wrap: anywhere;
		line-height: 1.2;
	}

	/* Im Dunkeln ist die Fläche unter dem gewählten hell, Grau wäre darauf nicht zu lesen. */
	.ladenwahl .an .zahl {
		color: inherit;
	}

	.ladenwahl button:not(.an) .zahl {
		color: var(--text-zweit);
	}

	.ladenwahl .zahl {
		font-weight: 400;
		font-variant-numeric: tabular-nums;
	}

	.zuordnen-text {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		margin: 0 0 var(--raum-3);
	}

	.zuordnen-liste {
		list-style: none;
		margin: 0;
		padding: 0 var(--raum-4);
		background: var(--flaeche);
		border-radius: var(--radius);
	}

	/* Bei großer Schrift rückt der Umschalter unter den Namen. */
	.zuordnen-liste li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--raum-2);
		min-height: var(--zeile);
		padding: var(--raum-1) 0;
	}

	.zuordnen-liste li + li {
		border-top: 0.5px solid var(--linie);
	}

	.zuordnen-name {
		flex: 1 1 5em;
		min-width: 0;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* Derselbe Umschalter, nur kleiner und so breit wie sein längstes Wort. */
	.mini {
		flex: none;
		max-width: 100%;
		margin-left: auto;
		display: grid;
		grid-auto-flow: column;
		grid-auto-columns: 1fr;
	}

	.mini button {
		padding: 0 var(--raum-2);
		font-size: min(var(--fussnote), 20px);
		overflow-wrap: anywhere;
	}

	/* „Überall“ ist der Normalfall und bleibt ruhig; nur echte
	   Zuordnungen fallen auf. */
	.mini:has(> .an:not(.ueberall))::before {
		background: var(--akzent);
	}

	.mini button.an:not(.ueberall) {
		color: var(--text-auf-akzent);
	}

	.ladenmarke {
		max-width: 100%;
		font-size: var(--fussnote);
		font-weight: 600;
		letter-spacing: 0.02em;
		color: var(--akzent);
		background: var(--akzent-leise);
		border-radius: var(--radius-rund);
		padding: 1px var(--raum-2);
	}

	.anderswo {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		padding: 0 var(--raum-4);
		margin: calc(var(--raum-2) * -1) 0 var(--raum-5);
	}

	.anderswo .textknopf {
		padding-left: var(--raum-1);
	}

	/* --- Erledigtes --- */
	.erledigt-kopf {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		padding-right: var(--raum-4);
	}

	.erledigt-kopf form {
		margin-left: auto;
	}

	/* Unter der Überschrift beginnt gleich der erste Posten. */
	.erledigt-kopf .textknopf::after {
		top: auto;
		bottom: 0;
		translate: -50% 0;
	}

	.textknopf {
		background: none;
		border: none;
		color: var(--akzent);
		font-size: var(--unterzeile);
		cursor: pointer;
		padding: var(--raum-1) var(--raum-2);
	}

	/* --- Leerer Zustand --- */
	.leer {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: var(--raum-2);
		padding: var(--raum-6) 0 var(--raum-7);
		color: var(--text-dritt);
	}

	.leer-titel {
		font-size: var(--titel-3);
		font-weight: 600;
		color: var(--text);
		margin-top: var(--raum-2);
	}

	.leer-text {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
	}

	.chips {
		list-style: none;
		margin: var(--raum-1) 0 var(--raum-3);
		padding: 0;
		display: flex;
		flex-wrap: wrap;
		gap: var(--raum-2);
		justify-content: center;
	}

	.chips button {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		min-height: 36px;
		padding: 0 var(--raum-3) 0 var(--raum-2);
		border: 0.5px solid var(--linie);
		border-radius: var(--radius-rund);
		background: var(--flaeche);
		color: var(--text);
		font-size: var(--unterzeile);
		cursor: pointer;
	}

	.chips button:active {
		background: var(--flaeche-gedrueckt);
	}

	.chip-plus {
		display: grid;
		place-items: center;
		width: 20px;
		height: 20px;
		border-radius: var(--radius-rund);
		background: var(--akzent-leise);
		color: var(--akzent);
		font-weight: 600;
		line-height: 1;
	}

	/* --- Bald wieder dran --- */
	.dran {
		margin: calc(var(--raum-2) * -1) 0 var(--raum-4);
	}

	/* Eine Zeile zum Wischen statt mehrerer Zeilen Chips: die Liste
	   darunter bleibt oben. */
	.dran-chips {
		flex-wrap: nowrap;
		justify-content: flex-start;
		overflow-x: auto;
		margin: 0;
		padding: 0 var(--raum-1) var(--raum-1);
		scrollbar-width: none;
		-webkit-overflow-scrolling: touch;
	}

	.dran-chips::-webkit-scrollbar {
		display: none;
	}

	.dran-chips li {
		flex: 0 0 auto;
		-webkit-touch-callout: none;
		-webkit-user-select: none;
		user-select: none;
	}

	.leer-fuss {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		max-width: 24rem;
	}

	.leer-fuss .menge {
		color: var(--text-zweit);
	}
</style>
