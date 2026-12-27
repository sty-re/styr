<script lang="ts" module>
	export type KameraScanDaten = {
		schluessel: string;
		richtung: 'ein' | 'aus';
		zeit: string;
		/** Wie viele Scans; nur nach „Code gehört zu etwas anderem“ mehr als einer. */
		faktor?: number;
		/** Der gelesene GS1-Text für Datum, Los und Seriennummer (styr-intern #81). */
		gs1?: string;
	};
</script>

<script lang="ts">
	/**
	 * Codes mit der iPhone-Kamera scannen (2026-12-06, styr-intern #76), im Blatt
	 * auf der Vorratsseite. Für Küche und Tiefkühler, wo keine Station steht.
	 *
	 * Derselbe Weg wie an der Station, kein zweiter im Server: Jeder Scan
	 * geht an die Aktion `scan` von /vorrat/station, mit `geraet=kamera`.
	 * Bekanntes wird gebucht, Unbekanntes meldet die Komponente nach außen
	 * (`onunbekannt`), die Vorratsseite öffnet dann ihr Zuordnen-Blatt.
	 *
	 * Anders als an der Station wählt man die Richtung selbst (Entnehmen
	 * oder Einräumen): Am iPhone sieht man den Schalter, und die Station
	 * rät nur, weil sie keinen hat. Einräumen nimmt wie dort einen frischen
	 * Kauf aus dem Wagen.
	 *
	 * Eine Packung, die im Bild bleibt, bucht einmal. Erst wenn sie
	 * `WEG_MS` lang nicht mehr zu sehen war, zählt sie neu – so lassen sich
	 * zwei gleiche Dosen nacheinander scannen.
	 *
	 * Ohne Live-Bild (keine Erlaubnis, Mac ohne Kamera) geht ein Foto.
	 */
	import { pfad } from '#lib/pfad';
	import { aktion_rufen, neu_laden, zur_anmeldung } from '#lib/netz';
	import { code_lesen, DoppelSperre, sperr_schluessel } from '#lib/scan';
	import { erkenner_laden, kamera_fehler, kamera_oeffnen, type Erkenner } from '#lib/kamera';
	import { menge_zeigen, einheit_fuer, zahl_zeigen } from '#lib/menge';
	import { haltbar_meldung } from '#lib/haltbarkeit';
	import type { BuchungAnzeige, ProduktAnzeige, ScanErgebnis } from '#lib/server/station';
	import ProduktFoto from './ProduktFoto.svelte';
	import Aktionsblatt from './Aktionsblatt.svelte';
	import Umbenennen from './Umbenennen.svelte';
	import { neue_id } from '#lib/uuid';

	let {
		aktiv,
		pause = false,
		richtung_start = 'aus',
		onunbekannt
	}: {
		/** Solange true, läuft die Kamera. */
		aktiv: boolean;
		/**
		 * Kamera an, aber nichts erkennen: solange das Zuordnen-Blatt darüber
		 * liegt (2026-12-06). So startet sie danach nicht neu.
		 */
		pause?: boolean;
		/**
		 * Vorgewählte Richtung beim Öffnen (2026-12-07): „+“ auf der
		 * Vorratsseite öffnet auf Einräumen, der Strichcode-Knopf auf
		 * Entnehmen. Umschalten geht weiter im Blatt.
		 */
		richtung_start?: 'aus' | 'ein';
		onunbekannt: (p: ProduktAnzeige, scan: KameraScanDaten) => void;
	} = $props();

	/** So lange muss eine Packung aus dem Bild sein, damit sie neu zählt. */
	const WEG_MS = 1500;
	/** Zwischen zwei Erkennungen; schneller bringt am iPhone nichts. */
	const TAKT_MS = 180;

	let richtung = $state<'aus' | 'ein'>('aus');
	let video: HTMLVideoElement | undefined = $state();
	let live = $state(false);
	let laedt = $state(false);
	let fehler = $state<string | null>(null);
	let beschaeftigt = $state(false);
	type Anzeige =
		/** `gs1`: der gelesene Text, wenn er Datum, Los oder Gewicht trägt. Wer umhängt oder umkehrt, soll sie nicht verlieren. */
		| { art: 'gebucht'; buchung: BuchungAnzeige; hinweis: string | null; zurueck: boolean; gs1?: string }
		| { art: 'meldung'; titel: string; text: string; farbe: 'knapp' | 'leer'; einraeumen?: { code: string; gs1?: string } };
	let anzeige = $state<Anzeige | null>(null);

	let strom: MediaStream | null = null;
	let erkenner: Erkenner | null = null;
	let uhr: ReturnType<typeof setTimeout> | undefined;
	let sperre = new DoppelSperre(WEG_MS);
	/** Zuletzt gelesen, für „Stattdessen einräumen“. */
	let letzter: { code: string; gs1?: string } | null = null;
	/** Darauf kam keine Antwort. Vielleicht ist es trotzdem gebucht: Derselbe Code noch einmal trägt deshalb denselben Schlüssel und zählt nur einmal. */
	let unklar: { code: string; scan: KameraScanDaten } | null = null;

	$effect(() => {
		if (aktiv) void starten();
		return stoppen;
	});

	async function starten() {
		fehler = null;
		richtung = richtung_start;
		anzeige = null; // Nicht die Meldung vom letzten Mal zeigen.
		laedt = true;
		sperre = new DoppelSperre(WEG_MS);
		try {
			erkenner = await erkenner_laden();
		} catch {
			laedt = false;
			fehler = 'Die Erkennung ließ sich nicht laden. Ist das iPhone online?';
			return;
		}
		try {
			strom = await kamera_oeffnen();
			if (!aktiv || !video) return stoppen();
			video.srcObject = strom;
			await video.play();
			live = true;
			takt();
		} catch (f) {
			fehler = kamera_fehler(f);
		} finally {
			laedt = false;
		}
	}

	function stoppen() {
		clearTimeout(uhr);
		live = false;
		strom?.getTracks().forEach((t) => t.stop());
		strom = null;
		if (video) video.srcObject = null;
	}

	/** Solange eine Frage offen ist, bucht die Kamera dahinter nichts weiter: „Ändern“ träfe sonst die Packung, die gerade ins Bild kam. */
	const haelt = () => pause || aendern_offen || umbenennen !== null;

	function takt() {
		clearTimeout(uhr);
		uhr = setTimeout(async () => {
			if (!live || !video || !erkenner) return;
			if (!beschaeftigt && !haelt() && video.readyState >= 2) {
				try {
					for (const r of await erkenner.detect(video)) {
						// Zwei Codes in einem Bild, und schon der erste fragt nach: Der zweite kommt danach dran.
						if (haelt()) break;
						await gelesen(r.rawValue);
					}
				} catch {
					// Ein Bild ohne Ergebnis; das nächste kommt gleich.
				}
			}
			takt();
		}, TAKT_MS);
	}

	/** Ein Foto statt Live-Bild. */
	async function foto(e: Event & { currentTarget: HTMLInputElement }) {
		const datei = e.currentTarget.files?.[0];
		e.currentTarget.value = '';
		if (!datei) return;
		try {
			erkenner ??= await erkenner_laden();
			const bild = await createImageBitmap(datei);
			const r = await erkenner.detect(bild);
			bild.close();
			if (r.length === 0) {
				anzeige = { art: 'meldung', farbe: 'knapp', titel: 'Kein Code gefunden', text: 'Näher ran und den Code ganz ins Bild nehmen.' };
				return;
			}
			sperre = new DoppelSperre(WEG_MS); // Ein Foto ist immer ein neuer Scan.
			await gelesen(r[0].rawValue);
		} catch {
			fehler = 'Die Erkennung ließ sich nicht laden. Ist das iPhone online?';
		}
	}

	async function gelesen(text: string) {
		const g = code_lesen(text);
		const t = Date.now();
		// Nicht-Produkte nur einmal melden, solange sie im Bild sind.
		const schluessel = g.art === 'produkt' ? sperr_schluessel(g, text) : `${g.art}:${text}`;
		if (!sperre.neu(schluessel, 'kamera', t)) return;

		if (g.art === 'waage') {
			anzeige = { art: 'meldung', farbe: 'knapp', titel: 'Frischware', text: 'Das Etikett nennt nur Preis oder Gewicht, nicht die Ware. Bitte von Hand eintragen.' };
			return;
		}
		if (g.art === 'kein_produkt') {
			anzeige = { art: 'meldung', farbe: 'knapp', titel: 'Kein Produktcode', text: 'Das ist eine Adresse oder ein Text, keine Ware.' };
			return;
		}
		if (g.art !== 'produkt') {
			anzeige = { art: 'meldung', farbe: 'leer', titel: 'Nicht lesbar', text: 'Den Code bitte noch einmal ins Bild halten.' };
			return;
		}
		await buchen(g.gtin, richtung, g.quelle === 'digital_link' || g.quelle === 'elementfolge' ? text : undefined);
	}

	async function aktion<T>(name: string, felder: Record<string, string>): Promise<{ ok: true; daten: T } | { ok: false; netz: boolean; fehler: string | null }> {
		const r = await aktion_rufen<T>(pfad(`/vorrat/station?/${name}`), felder);
		if (r.art === 'ok') return { ok: true, daten: r.daten };
		if (r.art === 'abgemeldet') zur_anmeldung();
		return r.art === 'nein' ? { ok: false, netz: false, fehler: r.fehler } : { ok: false, netz: true, fehler: 'Keine Verbindung zu Styr.' };
	}

	/** `gs1`: der gelesene Text, wenn er Datum, Los oder Seriennummer tragen kann (styr-intern #81). */
	async function buchen(gtin: string, r_richtung: 'aus' | 'ein' = richtung, gs1?: string) {
		beschaeftigt = true;
		letzter = { code: gtin, gs1 };
		const scan: KameraScanDaten =
			unklar?.code === gtin && unklar.scan.richtung === r_richtung
				? unklar.scan
				: { schluessel: neue_id(), richtung: r_richtung, zeit: new Date().toISOString(), ...(gs1 ? { gs1 } : {}) };
		unklar = null;
		try {
			const r = await aktion<{ ergebnis: ScanErgebnis }>('scan', {
				code: gtin,
				schluessel: scan.schluessel,
				zeit: scan.zeit,
				richtung: scan.richtung,
				faktor: '1',
				geraet: 'kamera',
				...(gs1 ? { gs1 } : {})
			});
			if (!r.ok) {
				if (r.netz) unklar = { code: gtin, scan };
				anzeige = r.netz
					? { art: 'meldung', farbe: 'leer', titel: 'Keine Antwort', text: 'Bitte noch einmal scannen. Gezählt wird nur einmal.' }
					: { art: 'meldung', farbe: 'leer', titel: 'Das hat nicht geklappt', text: r.fehler ?? 'Bitte noch einmal scannen.' };
				return;
			}
			ergebnis_zeigen(r.daten.ergebnis, scan);
		} finally {
			beschaeftigt = false;
		}
	}

	/**
	 * Zeigt, was die Station geantwortet hat. Auch von außen: Nach dem
	 * Zuordnen im Blatt der Vorratsseite landet das Ergebnis wieder hier.
	 */
	export function ergebnis_zeigen(e: ScanErgebnis | null, scan: KameraScanDaten | null = null) {
		if (!e) {
			anzeige = null;
			return;
		}
		if (e.art === 'gebucht') {
			const b = e.buchung;
			anzeige = {
				art: 'gebucht',
				buchung: b,
				gs1: scan?.gs1,
				zurueck: false,
				hinweis: e.doppelt
					? 'War schon gebucht.'
					: e.aufDieListe
						? 'Geht zur Neige, steht jetzt auf der Einkaufsliste.'
						: e.ausDemWagen
							? 'War im Wagen, jetzt eingeräumt.'
							: b.richtung === 'aus' && b.jetzt <= 0
								? 'Jetzt ist keins mehr da.'
								: null
			};
			void neu_laden();
		} else if (e.art === 'leer') {
			anzeige = {
				art: 'meldung',
				farbe: 'knapp',
				titel: e.name,
				text: 'Laut Styr ist keins mehr da. Nichts gebucht.',
				einraeumen: letzter ?? undefined
			};
		} else if (e.art === 'schon_eingeraeumt') {
			anzeige = { art: 'meldung', farbe: 'knapp', titel: e.name, text: 'Schon eingeräumt. Nichts gebucht.' };
		} else if (e.art === 'schon_da') {
			anzeige = { art: 'meldung', farbe: 'knapp', titel: e.name, text: 'Diese Packung ist schon im Vorrat. Nichts gebucht.' };
		} else if (e.art === 'unbekannt' && scan) {
			anzeige = null;
			onunbekannt(e.produkt, scan);
		} else if (e.art === 'eingang') {
			anzeige = { art: 'meldung', farbe: 'knapp', titel: 'Wartet im Eingang', text: `Code ${e.code} lässt sich später auf der Vorratsseite zuordnen.` };
		}
	}

	/** Nach „keins mehr da“: Derselbe Code geht als Einräumen hinein. */
	async function stattdessen_einraeumen({ code, gs1 }: { code: string; gs1?: string }) {
		if (beschaeftigt) return;
		await buchen(code, 'ein', gs1);
	}

	/* --- „Ändern“ an der Ergebniskarte (2026-12-06) -----------------
	   Ein falscher Name fällt direkt nach dem Scan auf. Zwei Fälle:
	   Das Lebensmittel heißt falsch (umbenennen, gilt überall), oder der
	   Code gehört zu etwas anderem. Dann nimmt die Station-Aktion `falsch`
	   die Buchung zurück, und das Zuordnen-Blatt bucht neu. */
	let aendern_offen = $state(false);
	let umbenennen = $state<{ id: string; name: string } | null>(null);

	function aendern_umbenennen() {
		aendern_offen = false;
		if (anzeige?.art === 'gebucht') umbenennen = { id: anzeige.buchung.lebensmittelId, name: anzeige.buchung.name };
	}

	function umbenannt(name: string) {
		umbenennen = null;
		if (anzeige?.art === 'gebucht') anzeige = { ...anzeige, buchung: { ...anzeige.buchung, name } };
	}

	async function aendern_umhaengen() {
		aendern_offen = false;
		if (anzeige?.art !== 'gebucht') return;
		const { buchung: b, gs1 } = anzeige;
		const r = await aktion<{ produkt: ProduktAnzeige; richtung: 'ein' | 'aus'; faktor: number }>('falsch', { buchung: b.id });
		if (!r.ok) {
			anzeige = { art: 'meldung', farbe: 'leer', titel: 'Das hat nicht geklappt', text: r.fehler ?? 'Bitte noch einmal versuchen.' };
			return;
		}
		// Die Buchung ist zurückgenommen; endet das Zuordnen ohne Sichern, bleibt das so.
		anzeige = { ...anzeige, zurueck: true, hinweis: 'Zurückgenommen.' };
		void neu_laden();
		onunbekannt(r.daten.produkt, {
			schluessel: neue_id(),
			richtung: r.daten.richtung,
			zeit: new Date().toISOString(),
			faktor: r.daten.faktor,
			...(gs1 ? { gs1 } : {})
		});
	}

	async function rueckgaengig() {
		if (anzeige?.art !== 'gebucht' || anzeige.zurueck) return;
		const a = anzeige;
		const r = await aktion<{ buchung: BuchungAnzeige }>('rueckgaengig', { buchung: a.buchung.id });
		if (!r.ok) {
			anzeige = { art: 'meldung', farbe: 'leer', titel: 'Nicht zurückgenommen', text: r.fehler ?? 'Das hat nicht geklappt.' };
			return;
		}
		anzeige = { ...a, buchung: r.daten.buchung, zurueck: true, hinweis: 'Zurückgenommen.' };
		sperre = new DoppelSperre(WEG_MS);
		void neu_laden();
	}

	const veraenderung = (b: BuchungAnzeige) => {
		const m = Math.abs(b.menge);
		return `${b.richtung === 'ein' ? '+' : '−'}${zahl_zeigen(m)} ${einheit_fuer(m, b.einheit)}`;
	};
</script>

<div class="kamera">
	<div class="bild" class:aus={!live}>
		<!-- svelte-ignore a11y_media_has_caption -->
		<video bind:this={video} playsinline muted></video>
		{#if live}
			<div class="rahmen" aria-hidden="true"></div>
		{:else}
			<div class="statt">
				{#if laedt}
					<p>Kamera wird geöffnet …</p>
				{:else if fehler}
					<p>{fehler}</p>
				{/if}
				<!-- Erst wenn die Kamera nicht kommt, nicht schon beim Öffnen. -->
				{#if !laedt}
					<label class="knopf">
						Foto aufnehmen
						<input type="file" accept="image/*" capture="environment" onchange={foto} />
					</label>
				{/if}
			</div>
		{/if}
	</div>

	<div class="richtung" role="radiogroup" aria-label="Richtung">
		<button type="button" role="radio" aria-checked={richtung === 'aus'} class:wahl={richtung === 'aus'} onclick={() => (richtung = 'aus')}>Entnehmen</button>
		<button type="button" role="radio" aria-checked={richtung === 'ein'} class:wahl={richtung === 'ein'} onclick={() => (richtung = 'ein')}>Einräumen</button>
	</div>

	<div class="ergebnis" aria-live="polite">
		{#if anzeige?.art === 'gebucht'}
			{@const b = anzeige.buchung}
			{@const hm = anzeige.zurueck ? null : haltbar_meldung(b, (n) => menge_zeigen(n, b.einheit))}
			<div class="karte" class:zurueck={anzeige.zurueck} class:mit-foto={!!(b.produktId && b.foto)}>
				{#if b.produktId && b.foto}<ProduktFoto produktId={b.produktId} foto={b.foto} groesse={56} />{/if}
				<div class="zeile">
					<strong>{b.name}</strong>
					<span class="menge" class:ein={b.richtung === 'ein'}>{veraenderung(b)}</span>
				</div>
				{#if hm?.warnung}<span class="haltbar-warnung" class:abgelaufen={hm.stufe === 'abgelaufen'}>{hm.warnung}</span>{/if}
				{#if hm?.aelter}<span class="haltbar-aelter">{hm.aelter}</span>{/if}
				{#if hm?.datum}<span class="haltbar-datum">{hm.datum}</span>{/if}
				<div class="zeile klein">
					<span>jetzt {menge_zeigen(b.jetzt, b.einheit)}{anzeige.hinweis ? ` · ${anzeige.hinweis}` : ''}</span>
					{#if !anzeige.zurueck}
						<span class="knoepfe">
							<button type="button" class="leise" onclick={() => (aendern_offen = true)}>Ändern</button>
							<button type="button" class="leise" onclick={rueckgaengig}>Rückgängig</button>
						</span>
					{/if}
				</div>
			</div>
		{:else if anzeige?.art === 'meldung'}
			{@const code = anzeige.einraeumen}
			<div class="karte {anzeige.farbe}">
				<strong>{anzeige.titel}</strong>
				<span class="klein">{anzeige.text}</span>
				{#if code}
					<button type="button" class="leise auf-signal" disabled={beschaeftigt} onclick={() => stattdessen_einraeumen(code)}>Stattdessen einräumen</button>
				{/if}
			</div>
		{:else}
			<p class="leer">Code ins Bild halten. EAN, QR und Data Matrix gehen.</p>
		{/if}
	</div>
</div>

<Aktionsblatt
	offen={aendern_offen}
	nachricht={anzeige?.art === 'gebucht' ? `„${anzeige.buchung.name}“` : undefined}
	aktionen={[
		{ text: 'Lebensmittel umbenennen', tun: aendern_umbenennen },
		...(anzeige?.art === 'gebucht' && anzeige.buchung.produktId ? [{ text: 'Code gehört zu etwas anderem', tun: aendern_umhaengen }] : [])
	]}
	onabbrechen={() => (aendern_offen = false)}
/>
<Umbenennen lebensmittel={umbenennen} onfertig={umbenannt} onschliessen={() => (umbenennen = null)} />

<style>
	.knoepfe {
		display: inline-flex;
		gap: var(--raum-4);
	}
	.kamera {
		display: flex;
		flex-direction: column;
		gap: var(--raum-4);
	}
	.bild {
		position: relative;
		aspect-ratio: 4 / 3;
		border-radius: var(--radius-gross);
		overflow: hidden;
		background: #000;
	}
	.bild.aus {
		background: var(--flaeche-tief);
	}
	video {
		width: 100%;
		height: 100%;
		object-fit: cover;
		display: block;
	}
	.bild.aus video {
		display: none;
	}
	.rahmen {
		position: absolute;
		inset: 22% 12%;
		border: 2px solid rgba(255, 255, 255, 0.85);
		border-radius: var(--radius);
		box-shadow: 0 0 0 100vmax rgba(0, 0, 0, 0.25);
	}
	.statt {
		position: absolute;
		inset: 0;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		gap: var(--raum-3);
		padding: var(--raum-4);
		text-align: center;
		color: var(--text-zweit);
		font-size: var(--unterzeile);
	}
	.statt p {
		margin: 0;
	}
	.knopf {
		color: var(--akzent);
		font-weight: 600;
		font-size: 1rem;
		cursor: pointer;
		padding: var(--raum-2) var(--raum-4);
		min-height: var(--treffflaeche);
		display: inline-flex;
		align-items: center;
	}
	.knopf input {
		position: absolute;
		width: 1px;
		height: 1px;
		opacity: 0;
		pointer-events: none;
	}
	.richtung {
		display: grid;
		grid-template-columns: 1fr 1fr;
		background: var(--flaeche-gedrueckt);
		border-radius: 9px;
		padding: 2px;
	}
	.richtung button {
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		font-weight: 600;
		font-size: 0.95rem;
		border-radius: 7px;
		min-height: 36px;
		cursor: pointer;
	}
	.richtung button.wahl {
		background: var(--akzent);
		color: var(--text-auf-akzent);
	}
	.ergebnis {
		min-height: 64px;
	}
	.karte {
		display: flex;
		flex-direction: column;
		gap: 4px;
		padding: var(--raum-3) var(--raum-4);
		border-radius: var(--radius);
		background: var(--flaeche-hoch);
	}
	/* Foto links, die beiden Zeilen rechts daneben. */
	.karte.mit-foto {
		display: grid;
		grid-template-columns: auto 1fr;
		column-gap: var(--raum-3);
		align-items: center;
	}
	.karte.mit-foto > :global(.foto-rahmen) {
		grid-row: span 2;
	}
	/* Schrift in der Farbe, die auf der Fläche trägt; Grau las sich auf
	   Orange kaum (2026-12-06). Kontraste in app.css. */
	.karte.knapp {
		background: var(--signal-knapp-flaeche);
		color: var(--text-auf-knapp);
	}
	.karte.leer {
		background: var(--signal-leer-flaeche);
		color: var(--text-auf-leer);
	}
	.karte.knapp .klein,
	.karte.leer .klein,
	.karte .leise.auf-signal {
		color: inherit;
	}
	.leise.auf-signal {
		align-self: flex-start;
		font-weight: 700;
		text-decoration: underline;
		text-underline-offset: 3px;
	}
	/* Haltbarkeit nach dem Scan (styr-intern #84): Rand statt Fläche, gebucht ist es ja. */
	.haltbar-warnung,
	.haltbar-aelter,
	.haltbar-datum {
		grid-column: -2;
		font-size: var(--fussnote);
	}
	.haltbar-warnung,
	.haltbar-aelter {
		color: var(--signal-knapp);
		font-weight: 600;
	}
	.haltbar-warnung.abgelaufen {
		color: var(--signal-leer);
	}
	.haltbar-datum {
		color: var(--text-zweit);
	}
	.karte:has(.haltbar-warnung.abgelaufen) {
		box-shadow: inset 0 0 0 2px var(--signal-leer-flaeche);
	}
	.karte.zurueck strong,
	.karte.zurueck .menge {
		text-decoration: line-through;
		color: var(--text-zweit);
	}
	.zeile {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--raum-3);
	}
	.menge {
		font-weight: 700;
		font-variant-numeric: tabular-nums;
	}
	.menge.ein {
		color: var(--signal-gut);
	}
	.klein {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
	}
	.leise {
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
		padding: var(--raum-2) 0;
		min-height: var(--treffflaeche);
	}
	.leer {
		margin: 0;
		color: var(--text-zweit);
		font-size: var(--unterzeile);
		text-align: center;
	}
</style>
