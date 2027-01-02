<script lang="ts">
	/**
	 * Die Scanstation im HWR (2026-12-06, styr-intern #57–#73, Konzept vom
	 * 2026-12-05). Ein Präsentationsscanner tippt den Code wie eine
	 * Tastatur, diese Seite hört mit – ohne Eingabefeld.
	 *
	 * Bedienung ohne Hinsehen: Wer eine Dose aus dem Regal nimmt, scannt
	 * und geht. Jeder Ausgang hat deshalb eine Farbe über die ganze Fläche
	 * **und** einen eigenen Ton (zugebucht, abgebucht, unbekannt, Fehler).
	 * Töne spielt der Browser erst nach einer Berührung oder Taste; der
	 * erste Scan zählt dafür.
	 *
	 * Ohne Verbindung wartet jeder Scan im Gerät (localStorage) und wird
	 * nachgesendet; der Server bucht je Schlüssel einmal (styr-intern #73).
	 *
	 * Alle 30 Sekunden ein Lebenszeichen an Styr (styr-intern #75,
	 * lib/lebenszeichen.ts): fürs Monitoring und um nach dem Einspielen
	 * im Ruhezustand die neue Fassung zu laden.
	 */
	import { onMount } from 'svelte';
	import { dev, version } from '$app/env';
	import { code_lesen, DoppelSperre, ScanLeser, gtin_anzeigen, sperr_schluessel, type Taste } from '#lib/scan';
	import { menge_zeigen, zahl_zeigen, einheit_fuer } from '#lib/menge';
	import { pfad } from '#lib/pfad';
	import { SONSTIGES, zustand_bestimmen } from '#lib/orte';
	import { haltbar_meldung } from '#lib/haltbarkeit';
	import { live_verbinden } from '#lib/live';
	import { aktion_rufen, neu_laden, zur_anmeldung } from '#lib/netz';
	import { darf_neu_laden, entkoppelt, LEBENSZEICHEN_MS, VERSUCH_SCHLUESSEL, type Versuch } from '#lib/lebenszeichen';
	import Symbol from '#lib/components/Symbol.svelte';
	import ProduktFoto from '#lib/components/ProduktFoto.svelte';
	import type { PageData } from './$types';
	import type { BuchungAnzeige, ProduktAnzeige, ScanErgebnis, Richtung } from '#lib/server/station';
	import { neue_id } from '#lib/uuid';

	let { data }: { data: PageData } = $props();

	/** Zurück in den Ruhezustand nach einer Buchung. */
	const ANZEIGE_MS = 8000;
	/** Eine Einräum-Runde endet nach so viel Ruhe (Konzept: 2 Minuten). */
	const RUNDE_MS = 2 * 60 * 1000;
	/** „× 6“ von der Befehlskarte verfällt, wenn kein Scan folgt. */
	const FAKTOR_MS = 15_000;
	/** Ohne Antwort so lange: Der Scan wandert in die Warteschlange. */
	const ANTWORT_MS = 4000;
	const WARTESCHLANGE = 'styr-station-scans';
	/** So oft versucht es ein wartender Scan, auf den Styr nur mit einem Fehler antwortet, etwa weil die Datenbank noch startet. Danach hielte er die anderen auf. */
	const VERSUCHE = 40;

	/** `gs1`: der gelesene GS1-Text, wenn der Code Datum, Los oder Seriennummer tragen kann (styr-intern #81). */
	type Scan = { schluessel: string; code: string; zeit: string; richtung: Richtung; faktor: number; gs1?: string; /** So oft hat Styr ihn beim Nachsenden abgelehnt, ohne zu sagen, warum. */ mal?: number };

	type Anzeige =
		| { art: 'gebucht'; buchung: BuchungAnzeige; hinweis: string | null }
		| { art: 'meldung'; farbe: 'knapp' | 'leer' | 'akzent'; titel: string; text: string; nochmal?: Scan & { name: string } }
		| { art: 'zuordnen'; produkt: ProduktAnzeige; scan: Scan | null; fehler: string | null };

	let anzeige = $state<Anzeige | null>(null);
	let runde = $state<{ teile: BuchungAnzeige[]; bis: number } | null>(null);
	let faktor = $state<{ wert: number; bis: number } | null>(null);
	let blitz = $state<'gut' | 'akzent' | 'knapp' | 'leer' | null>(null);
	let warten = $state<Scan[]>([]);
	let jetzt = $state(Date.now());
	let zeit_anzeige: ReturnType<typeof setTimeout> | null = null;

	/* Zuordnen: die Wahl im Dialog. */
	let wahl = $state<string | null>(null); // Lebensmittel-Id oder 'neu'
	let z_menge = $state(1);
	let z_einheit = $state('Packung');
	let z_ort = $state<string>(SONSTIGES);

	let von_hand = $state(false);
	let hand_code = $state('');

	const leser = new ScanLeser(dev);
	const sperre = new DoppelSperre();

	/* --- Töne ---------------------------------------------------------- */
	let ton_ctx: AudioContext | null = null;
	let ton_an = $state(false);

	function ton_vorbereiten() {
		try {
			ton_ctx ??= new AudioContext();
			if (ton_ctx.state === 'suspended') void ton_ctx.resume();
			ton_an = ton_ctx.state === 'running' || ton_ctx.state === 'suspended';
		} catch {
			ton_an = false;
		}
	}

	/**
	 * Je Ausgang ein eigener Klang: hoch steigend, kurz, zweimal gleich,
	 * tief. `achtung` (styr-intern #84): zweimal tief, für eine Packung nach dem
	 * Verbrauchsdatum – gebucht ist sie trotzdem.
	 */
	function ton(art: 'ein' | 'aus' | 'unbekannt' | 'fehler' | 'achtung') {
		const c = ton_ctx;
		if (!c || c.state !== 'running') return;
		const folge: [number, number, OscillatorType][] = {
			ein: [[660, 0.09, 'sine'], [990, 0.14, 'sine']] as [number, number, OscillatorType][],
			aus: [[880, 0.12, 'sine']] as [number, number, OscillatorType][],
			unbekannt: [[520, 0.12, 'triangle'], [0, 0.06, 'sine'], [520, 0.12, 'triangle']] as [number, number, OscillatorType][],
			fehler: [[196, 0.4, 'square']] as [number, number, OscillatorType][],
			achtung: [[220, 0.16, 'square'], [0, 0.08, 'sine'], [220, 0.16, 'square']] as [number, number, OscillatorType][]
		}[art];
		let t = c.currentTime;
		for (const [f, dauer, form] of folge) {
			if (f > 0) {
				const o = c.createOscillator();
				const g = c.createGain();
				o.type = form;
				o.frequency.value = f;
				g.gain.setValueAtTime(0.0001, t);
				g.gain.exponentialRampToValueAtTime(form === 'square' ? 0.08 : 0.25, t + 0.01);
				g.gain.exponentialRampToValueAtTime(0.0001, t + dauer);
				o.connect(g).connect(c.destination);
				o.start(t);
				o.stop(t + dauer + 0.02);
			}
			t += dauer;
		}
	}

	function blitzen(farbe: typeof blitz) {
		blitz = null;
		requestAnimationFrame(() => (blitz = farbe));
		setTimeout(() => (blitz = null), 900);
	}

	/* --- Anzeige ------------------------------------------------------- */
	function zeigen(a: Anzeige | null, ms: number | null = ANZEIGE_MS) {
		anzeige = a;
		if (zeit_anzeige) clearTimeout(zeit_anzeige);
		zeit_anzeige = ms === null ? null : setTimeout(() => (anzeige = null), ms);
	}

	function melden(farbe: 'knapp' | 'leer' | 'akzent', titel: string, text: string, t: 'unbekannt' | 'fehler' = 'fehler') {
		ton(t);
		blitzen(farbe);
		zeigen({ art: 'meldung', farbe, titel, text }, 6000);
	}

	const im_runde = $derived(runde !== null && runde.bis > jetzt);
	const faktor_aktiv = $derived(faktor !== null && faktor.bis > jetzt ? faktor.wert : null);

	function runde_starten() {
		runde = { teile: runde?.teile ?? [], bis: Date.now() + RUNDE_MS };
	}
	function abgelaufenes_beenden(t: number) {
		jetzt = t;
		if (runde && runde.bis <= t) runde_beenden();
		if (faktor && faktor.bis <= t) faktor = null;
	}
	function runde_beenden() {
		runde = null;
		if (anzeige?.art !== 'zuordnen') zeigen(null);
	}

	/* --- Server -------------------------------------------------------- */
	/** `spaeter`: Es liegt an Styr, nicht am Scan. Noch einmal versuchen lohnt sich. */
	type Antwort<T> = { ok: true; daten: T } | { ok: false; netz: boolean; spaeter: boolean; fehler: string | null };

	async function aktion<T>(name: string, felder: Record<string, string | number | undefined>, ms = ANTWORT_MS): Promise<Antwort<T>> {
		const form: Record<string, string> = {};
		for (const [k, v] of Object.entries(felder)) if (v !== undefined) form[k] = String(v);
		const r = await aktion_rufen<T>(`?/${name}`, form, { ms });
		if (r.art === 'ok') return { ok: true, daten: r.daten };
		if (r.art === 'nein') return { ok: false, netz: false, spaeter: r.status >= 500, fehler: r.fehler };
		// Entfernt oder neu gekoppelt: Die Seite führt zum Koppeln, was wartet, bleibt im Gerät.
		if (r.art === 'abgemeldet') zur_anmeldung();
		return { ok: false, netz: true, spaeter: true, fehler: null };
	}

	const nachladen = () => void neu_laden();

	/* --- Warteschlange ohne Verbindung (styr-intern #73) -------------------- */
	function warten_lesen(): Scan[] {
		try {
			return JSON.parse(localStorage.getItem(WARTESCHLANGE) ?? '[]') as Scan[];
		} catch {
			return [];
		}
	}
	function warten_schreiben() {
		try {
			localStorage.setItem(WARTESCHLANGE, JSON.stringify(warten));
		} catch {
			// Kein Platz oder verboten: Dann warten sie nur, solange die Seite offen ist.
		}
	}

	let sendet = false;
	async function nachsenden() {
		if (sendet || warten.length === 0 || navigator.onLine === false) return;
		sendet = true;
		let geschickt = 0;
		const verworfen: string[] = [];
		try {
			while (warten.length > 0) {
				const { mal = 0, ...s } = warten[0];
				const r = await aktion<{ ergebnis: ScanErgebnis }>('scan', { ...s, nachgesendet: 'ja' }, 8000);
				if (!r.ok && r.spaeter && mal < VERSUCHE) {
					// Nur ein Fehler von Styr zählt. Ohne Netz wartet er, solange es dauert.
					if (!r.netz) {
						warten = [{ ...s, mal: mal + 1 }, ...warten.slice(1)];
						warten_schreiben();
					}
					break;
				}
				warten = warten.slice(1);
				warten_schreiben();
				if (r.ok) geschickt++;
				else verworfen.push(s.code);
			}
		} finally {
			sendet = false;
		}
		if (verworfen.length > 0) melden('leer', verworfen.length === 1 ? 'Ein Scan ging nicht' : `${verworfen.length} Scans gingen nicht`, `Bitte noch einmal scannen: ${verworfen.map(gtin_anzeigen).join(', ')}`);
		if (geschickt > 0) {
			nachladen();
			if (!anzeige) melden('akzent', geschickt === 1 ? 'Ein Scan nachgeholt' : `${geschickt} Scans nachgeholt`, 'Die Verbindung ist wieder da.', 'unbekannt');
		}
	}

	/* --- Ein Scan ------------------------------------------------------ */
	function neuer_scan(code: string, gs1?: string): Scan {
		const f = faktor_aktiv ?? 1;
		faktor = null;
		return {
			schluessel: neue_id(),
			code,
			zeit: new Date().toISOString(),
			richtung: im_runde ? 'ein' : 'auto',
			faktor: f,
			...(gs1 ? { gs1 } : {})
		};
	}

	async function scan_senden(s: Scan) {
		// Wartet schon etwas, bleibt die Reihenfolge: hinten anstellen.
		if (warten.length > 0 || navigator.onLine === false) {
			warten = [...warten, s];
			warten_schreiben();
			melden('leer', 'Ohne Verbindung', `${warten.length} ${warten.length === 1 ? 'Scan wartet' : 'Scans warten'} und ${warten.length === 1 ? 'wird' : 'werden'} nachgesendet.`);
			void nachsenden();
			return;
		}
		const r = await aktion<{ ergebnis: ScanErgebnis }>('scan', { ...s });
		// Während die Antwort unterwegs war, fragte schon ein anderer nach dem Lebensmittel: Der geht in den Eingang, statt verloren.
		if (anzeige?.art === 'zuordnen') await spaeter();
		if (!r.ok) {
			if (r.netz) {
				warten = [...warten, s];
				warten_schreiben();
				melden('leer', 'Ohne Verbindung', 'Der Scan wartet und wird nachgesendet.');
				return;
			}
			melden('leer', 'Das hat nicht geklappt', r.fehler ?? 'Bitte noch einmal scannen.');
			return;
		}
		ergebnis_zeigen(r.daten.ergebnis, s);
	}

	/** Der gelesene Text zu einer Buchung, wenn er Datum, Los oder Gewicht trägt: „Falsches Produkt?“ bucht neu, und beides soll dabei bleiben. */
	const gs1_von = new Map<string, string>();

	function ergebnis_zeigen(e: ScanErgebnis | null, s: Scan | null) {
		if (!e) return;
		if (e.art === 'gebucht') {
			const b = e.buchung;
			if (s?.gs1) gs1_von.set(b.id, s.gs1);
			if (e.runde || (im_runde && b.richtung === 'ein')) {
				runde_starten();
				if (runde && !e.doppelt) runde.teile = [b, ...runde.teile.filter((t) => t.id !== b.id)];
			}
			const hinweis = e.doppelt
				? 'War schon gebucht.'
				: e.aufDieListe
					? 'Geht zur Neige, steht jetzt auf der Einkaufsliste.'
					: e.ausDemWagen
						? 'War im Wagen, auf der Einkaufsliste eingeräumt.'
						: e.runde
							? 'Einkauf erkannt, Einräumen läuft.'
							: b.richtung === 'aus' && b.jetzt <= 0
								? 'Jetzt ist keins mehr da.'
								: null;
			// Nach dem Verbrauchsdatum entnommen (styr-intern #84): rot und tief, aber gebucht.
			const abgelaufen = b.richtung === 'aus' && !e.doppelt && haltbar_meldung(b, String)?.stufe === 'abgelaufen';
			ton(abgelaufen ? 'achtung' : b.richtung === 'ein' ? 'ein' : 'aus');
			blitzen(abgelaufen ? 'leer' : b.richtung === 'ein' ? 'gut' : 'akzent');
			zeigen({ art: 'gebucht', buchung: b, hinweis }, abgelaufen ? 10_000 : ANZEIGE_MS);
			nachladen();
			return;
		}
		if (e.art === 'leer') {
			melden('knapp', e.name, 'Laut Styr ist keins mehr da. Nichts gebucht.');
			return;
		}
		if (e.art === 'schon_eingeraeumt') {
			ton('unbekannt');
			blitzen('knapp');
			zeigen(
				{
					art: 'meldung',
					farbe: 'knapp',
					titel: e.name,
					text: 'Schon eingeräumt. Nichts gebucht.',
					// Der Schlüssel steht schon fest: Zweimal getippt bucht einmal.
					nochmal: s ? { ...s, schluessel: neue_id(), richtung: 'aus', name: e.name } : undefined
				},
				15_000
			);
			return;
		}
		if (e.art === 'schon_da') {
			melden('knapp', e.name, 'Diese Packung ist schon im Vorrat. Nichts gebucht.');
			return;
		}
		if (e.art === 'eingang') {
			melden('knapp', 'Wartet im Eingang', `Code ${e.code} wird am iPhone im Vorrat zugeordnet.`, 'unbekannt');
			return;
		}
		// Unbekannt: zuordnen.
		ton('unbekannt');
		blitzen('knapp');
		zuordnen_oeffnen(e.produkt, s);
	}

	function zuordnen_oeffnen(p: ProduktAnzeige, s: Scan | null) {
		wahl = p.lebensmittelId ?? p.vorschlaege[0]?.id ?? (p.neuerName ? 'neu' : null);
		z_menge = p.menge;
		z_einheit = p.einheit;
		z_ort = p.ort;
		zeigen({ art: 'zuordnen', produkt: p, scan: s, fehler: null }, null);
	}

	/** Was gerade zum Zuordnen offen ist, geht in den Eingang (nächster Scan, „Später“). */
	async function spaeter() {
		if (anzeige?.art !== 'zuordnen') return;
		const { produkt, scan } = anzeige;
		zeigen(null);
		if (!scan) return;
		const r = await aktion('spaeter', {
			produkt: produkt.id,
			richtung: scan.richtung,
			faktor: scan.faktor,
			schluessel: scan.schluessel,
			zeit: scan.zeit
		});
		if (!r.ok) melden('leer', 'Nicht gemerkt', 'Der Scan ging verloren. Bitte noch einmal scannen.');
		else nachladen();
	}

	async function zuordnen() {
		if (anzeige?.art !== 'zuordnen' || !wahl) return;
		const { produkt, scan } = anzeige;
		const r = await aktion<{ ergebnis: ScanErgebnis | null }>('zuordnen', {
			produkt: produkt.id,
			lebensmittel: wahl === 'neu' ? '' : wahl,
			neuer_name: wahl === 'neu' ? produkt.neuerName : '',
			menge: z_menge,
			einheit: z_einheit,
			ort: z_ort,
			...(scan ? { schluessel: scan.schluessel, richtung: scan.richtung, faktor: scan.faktor, zeit: scan.zeit, gs1: scan.gs1 } : {})
		});
		if (!r.ok) {
			anzeige = { ...anzeige, fehler: r.netz ? 'Keine Verbindung – noch einmal versuchen.' : (r.fehler ?? 'Das hat nicht geklappt.') };
			return;
		}
		zeigen(null);
		if (r.daten.ergebnis) ergebnis_zeigen(r.daten.ergebnis, scan);
		else nachladen();
	}

	const trotzdem_entnehmen = ({ name: _, ...s }: Scan & { name: string }) => scan_senden(s);

	/* --- Korrektur der letzten Buchung --------------------------------- */
	const buchung_ersetzen = (b: BuchungAnzeige) => {
		if (runde) runde.teile = runde.teile.map((t) => (t.id === b.id ? b : t));
		if (anzeige?.art === 'gebucht' && anzeige.buchung.id === b.id) zeigen({ ...anzeige, buchung: b });
	};
	/** Was der Stepper zuletzt wollte. Er zählt gleich weiter, und geschickt wird immer nur das Letzte: Früher galt ein zweiter schneller Tipp nicht. */
	let gewuenscht: { b: BuchungAnzeige; anzahl: number } | null = null;
	let setzt = false;
	async function anzahl_setzen(b: BuchungAnzeige, anzahl: number) {
		if (anzahl < 1 || !b.jeScan) return;
		gewuenscht = { b, anzahl };
		buchung_ersetzen({ ...b, anzahl, menge: Math.sign(b.menge) * anzahl * b.jeScan, jetzt: b.jetzt + Math.sign(b.menge) * (anzahl - b.anzahl) * b.jeScan });
		if (setzt) return;
		setzt = true;
		let da = b;
		while (gewuenscht) {
			const w: { b: BuchungAnzeige; anzahl: number } = gewuenscht;
			gewuenscht = null;
			const r = await aktion<{ buchung: BuchungAnzeige }>('anzahl', { buchung: w.b.id, anzahl: w.anzahl });
			if (r.ok) {
				da = r.daten.buchung;
				if (!gewuenscht) buchung_ersetzen(da);
				continue;
			}
			gewuenscht = null;
			buchung_ersetzen(da);
			melden('leer', 'Nicht geändert', r.netz ? 'Keine Verbindung.' : (r.fehler ?? 'Das hat nicht geklappt.'));
		}
		setzt = false;
		nachladen();
	}

	async function rueckgaengig(b: BuchungAnzeige | null) {
		const r = await aktion<{ buchung: BuchungAnzeige }>('rueckgaengig', b ? { buchung: b.id } : {});
		if (!r.ok) {
			melden('leer', 'Nichts zurückgenommen', r.netz ? 'Keine Verbindung.' : (r.fehler ?? 'Das hat nicht geklappt.'));
			return;
		}
		const neu = r.daten.buchung;
		if (runde) runde.teile = runde.teile.filter((t) => t.id !== neu.id);
		ton('aus');
		blitzen('akzent');
		zeigen({ art: 'gebucht', buchung: neu, hinweis: 'Zurückgenommen.' }, 5000);
		nachladen();
	}

	async function falsches_produkt(b: BuchungAnzeige) {
		const r = await aktion<{ produkt: ProduktAnzeige; richtung: 'ein' | 'aus'; faktor: number }>('falsch', { buchung: b.id });
		if (!r.ok) {
			melden('leer', 'Das hat nicht geklappt', r.netz ? 'Keine Verbindung.' : 'Bitte am iPhone im Vorrat ändern.');
			return;
		}
		if (runde) runde.teile = runde.teile.filter((t) => t.id !== b.id);
		const p = r.daten.produkt;
		zuordnen_oeffnen(p, {
			schluessel: neue_id(),
			code: p.code,
			zeit: new Date().toISOString(),
			richtung: r.daten.richtung,
			faktor: r.daten.faktor,
			gs1: gs1_von.get(b.id)
		});
		nachladen();
	}

	/* --- Gelesenes verarbeiten ----------------------------------------- */
	async function gelesen(text: string) {
		const g = code_lesen(text);
		const t = Date.now();
		// Schlief das Gerät, ging auch die Uhr unten nicht weiter: Der erste Scan Stunden später gehört nicht mehr zur Runde.
		abgelaufenes_beenden(t);
		if (g.art === 'befehl') {
			if (!sperre.neu(`befehl:${g.befehl}:${g.faktor ?? ''}`, 'befehl', t)) return;
			if (g.befehl === 'einraeumen') {
				runde_starten();
				ton('ein');
				blitzen('gut');
				zeigen(null);
			} else if (g.befehl === 'fertig') {
				runde_beenden();
				ton('aus');
			} else if (g.befehl === 'rueckgaengig') {
				await rueckgaengig(null);
			} else if (g.befehl === 'mal' && g.faktor) {
				faktor = { wert: g.faktor, bis: Date.now() + FAKTOR_MS };
				ton('unbekannt');
			}
			return;
		}
		if (g.art === 'waage') return melden('knapp', 'Frischware', 'Dieses Etikett nennt nur Preis oder Gewicht, nicht die Ware. Bitte von Hand im Vorrat.');
		if (g.art === 'kein_produkt') return melden('knapp', 'Kein Produktcode', 'Bitte den Strichcode zeigen.');
		if (g.art === 'nicht_lesbar') return melden('knapp', 'Code noch nicht lesbar', 'Bitte den Strichcode zeigen.');
		if (g.art === 'unlesbar') return melden('leer', 'Nicht richtig gelesen', 'Bitte noch einmal scannen.');

		if (!sperre.neu(sperr_schluessel(g, text), g.quelle, t)) return;
		if (runde) runde.bis = Date.now() + RUNDE_MS;
		// Ein offener Dialog hält die Runde nicht auf: Das Produkt wartet im Eingang.
		if (anzeige?.art === 'zuordnen') await spaeter();
		await scan_senden(neuer_scan(g.gtin, g.quelle === 'digital_link' || g.quelle === 'elementfolge' ? text : undefined));
	}

	function taste(e: KeyboardEvent) {
		ton_vorbereiten();
		letzte_handlung = Date.now();
		// Im Feld „Code von Hand“ tippt man selbst.
		const ziel = e.target as HTMLElement | null;
		if (ziel && (ziel.tagName === 'INPUT' || ziel.tagName === 'TEXTAREA' || ziel.isContentEditable)) return;
		const t: Taste = {
			code: e.code,
			key: e.key,
			shiftKey: e.shiftKey,
			ctrlKey: e.ctrlKey,
			altKey: e.altKey,
			metaKey: e.metaKey
		};
		if (e.key === 'Enter' || (!e.metaKey && !e.altKey && e.key.length === 1) || (e.ctrlKey && e.code === 'BracketRight')) {
			// Kein Zeichen in Knöpfe oder Formulare, kein Leerzeichen zum Scrollen.
			e.preventDefault();
		}
		const text = leser.taste(t, e.timeStamp || performance.now());
		if (text) void gelesen(text);
	}

	function hand_senden(e: SubmitEvent) {
		e.preventDefault();
		const c = hand_code.trim();
		if (!c) return;
		hand_code = '';
		von_hand = false;
		void gelesen(c);
	}

	/* --- Lebenszeichen und neue Fassung (styr-intern #75) -------------------- */
	let letzte_handlung = Date.now();

	function beschaeftigt() {
		return (
			anzeige !== null ||
			im_runde ||
			faktor_aktiv !== null ||
			von_hand ||
			warten.length > 0 ||
			sendet ||
			document.querySelector('dialog[open]') !== null
		);
	}

	function versuch_lesen(): Versuch | null {
		try {
			return JSON.parse(sessionStorage.getItem(VERSUCH_SCHLUESSEL) ?? 'null') as Versuch | null;
		} catch {
			return null;
		}
	}

	async function lebenszeichen() {
		if (navigator.onLine === false) return;
		try {
			const antwort = await fetch(pfad('/vorrat/station/lebenszeichen'), {
				cache: 'no-store',
				signal: AbortSignal.timeout(8000)
			});
			if (entkoppelt(antwort)) {
				location.assign(pfad('/station/koppeln'));
				return;
			}
			if (!antwort.ok) return;
			const { fassung } = (await antwort.json()) as { fassung: string };
			const lage = {
				hier: version,
				server: fassung,
				beschaeftigt: beschaeftigt(),
				letzte_handlung,
				jetzt: Date.now(),
				versuch: versuch_lesen()
			};
			if (!darf_neu_laden(lage)) return;
			sessionStorage.setItem(VERSUCH_SCHLUESSEL, JSON.stringify({ fassung, zeit: lage.jetzt } satisfies Versuch));
			location.reload();
		} catch {
			/* Ohne Antwort: Das nächste Lebenszeichen versucht es wieder. */
		}
	}

	/* --- Bildschirm wach halten (wie im Kochmodus) --------------------- */
	type Sperre = { release: () => Promise<void>; addEventListener: (t: string, f: () => void) => void };
	let wach: Sperre | null = null;
	async function wach_halten() {
		const wl = (navigator as Navigator & { wakeLock?: { request: (t: 'screen') => Promise<Sperre> } }).wakeLock;
		if (!wl || wach) return;
		try {
			wach = await wl.request('screen');
			wach.addEventListener('release', () => (wach = null));
		} catch {
			/* nicht erlaubt – dann eben nicht */
		}
	}

	onMount(() => {
		warten = warten_lesen();
		void wach_halten();
		void nachsenden();
		const uhr = setInterval(() => {
			abgelaufenes_beenden(Date.now());
		}, 1000);
		const nochmal = setInterval(() => void nachsenden(), 15_000);
		void lebenszeichen();
		const puls = setInterval(() => void lebenszeichen(), LEBENSZEICHEN_MS);
		const sichtbar = () => {
			if (document.visibilityState !== 'visible') return;
			void wach_halten();
			nachladen();
			void nachsenden();
		};
		const online = () => void nachsenden();
		const beruehrt = () => {
			ton_vorbereiten();
			letzte_handlung = Date.now();
		};
		document.addEventListener('visibilitychange', sichtbar);
		window.addEventListener('online', online);
		window.addEventListener('pointerdown', beruehrt);
		const live_ab = live_verbinden('vorrat');
		return () => {
			clearInterval(uhr);
			clearInterval(nochmal);
			clearInterval(puls);
			document.removeEventListener('visibilitychange', sichtbar);
			window.removeEventListener('online', online);
			window.removeEventListener('pointerdown', beruehrt);
			live_ab();
			void wach?.release();
		};
	});

	/* --- Anzeigehilfen ------------------------------------------------- */
	const MASSE = new Set(['g', 'kg', 'ml', 'l']);
	function gross(b: BuchungAnzeige) {
		const zeichen = b.menge > 0 ? '+' : b.menge < 0 ? '−' : '±';
		const zahl = zahl_zeigen(Math.abs(b.menge));
		return MASSE.has(b.einheit) ? `${zeichen}${zahl} ${b.einheit}` : `${zeichen}${zahl}`;
	}
	function kurz(menge: number, einheit: string) {
		const zeichen = menge > 0 ? '+' : '−';
		return MASSE.has(einheit) ? `${zeichen}${zahl_zeigen(Math.abs(menge))} ${einheit}` : `${zeichen}${zahl_zeigen(Math.abs(menge))}`;
	}
	function wann(iso: string) {
		const d = new Date(iso);
		const heute = new Date();
		const gestern = new Date();
		gestern.setDate(heute.getDate() - 1);
		if (d.toDateString() === heute.toDateString()) {
			return Date.now() - d.getTime() < 60_000 ? 'jetzt' : d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
		}
		if (d.toDateString() === gestern.toDateString()) return 'gestern';
		return d.toLocaleDateString('de-DE', { weekday: 'short' });
	}
	const EINHEITEN = ['Packung', 'Stück', 'Dose', 'Flasche', 'Glas', 'Beutel', 'g', 'ml'];
	const einheiten_fuer = (aktuell: string) => (EINHEITEN.includes(aktuell) ? EINHEITEN : [aktuell, ...EINHEITEN]);
	const schritt_fuer = (einheit: string) => (einheit === 'g' || einheit === 'ml' ? 50 : 1);
	const runde_teile = $derived(runde ? runde.teile.reduce((n, t) => n + (t.anzahl ?? 1), 0) : 0);
	const rest_runde = $derived(runde ? Math.max(0, Math.ceil((runde.bis - jetzt) / 1000)) : 0);
</script>

<svelte:head><title>Station {data.station.name} – Styr</title></svelte:head>
<svelte:document onkeydown={taste} />

<div class="station" class:blitz-gut={blitz === 'gut'} class:blitz-akzent={blitz === 'akzent'} class:blitz-knapp={blitz === 'knapp'} class:blitz-leer={blitz === 'leer'}>
	<header class="leiste">
		<!-- Ein gekoppeltes Gerät (styr-intern #74) kommt nicht in die App, also kein Weg dorthin. -->
		{#if !data.gekoppelt}
			<a class="zurueck treffziel" href={pfad('/vorrat')} aria-label="Zurück zum Vorrat">
				<span class="winkel"><Symbol name="winkel-links" groesse="1.3em" /></span>
				Vorrat
			</a>
		{/if}
		<span class="modus" class:ein={im_runde} role="status">
			<Symbol name={im_runde ? 'pfeil-runter' : 'pfeil-hoch'} groesse="1.1em" />
			{im_runde ? 'Einräumen' : 'Entnehmen'}
		</span>
		{#if faktor_aktiv}
			<span class="modus faktor" role="status">× {faktor_aktiv} für den nächsten Scan</span>
		{/if}
		<span class="rest">Station {data.station.name}</span>
		{#if warten.length > 0}
			<span class="modus fehlt" role="alert">Ohne Verbindung · {warten.length} {warten.length === 1 ? 'Scan wartet' : 'Scans warten'}</span>
		{/if}
		{#if !ton_an}
			<button type="button" class="leistenknopf treffziel" onclick={ton_vorbereiten}>Töne an</button>
		{/if}
		<button type="button" class="leistenknopf treffziel" onclick={() => (von_hand = !von_hand)} aria-expanded={von_hand}>Code von Hand</button>
	</header>

	{#if von_hand}
		<form class="hand" onsubmit={hand_senden}>
			<label class="nur-vorlesen" for="hand-code">Code</label>
			<!-- svelte-ignore a11y_autofocus -->
			<input id="hand-code" bind:value={hand_code} inputmode="numeric" autocomplete="off" placeholder="EAN oder Befehl (STREIN …)" autofocus />
			<button type="submit" class="knopf treffziel voll">Scannen</button>
		</form>
	{/if}

	{#if anzeige?.art === 'zuordnen'}
		{@const p = anzeige.produkt}
		<section class="zuordnen" aria-labelledby="neu-titel">
			<p class="klein">Neues Produkt · <span class="ziffern">{p.code}</span></p>
			<div class="neu-kopf">
				{#if p.foto}<ProduktFoto produktId={p.id} foto={p.foto} groesse={96} quelle_zeigen />{/if}
				<h1 id="neu-titel">{p.bezeichnung ?? 'Unbekannter Code'}{#if p.packung}<span class="packung">, {p.packung}</span>{/if}</h1>
			</div>
			<p class="klein">
				{#if p.bezeichnung}Name von Open Food Facts{#if p.marke} · {p.marke}{/if}. Was ist das bei uns?{:else if data.open_food_facts}Open Food Facts kennt den Code nicht. Ordne ihn zu oder später am iPhone.{:else}Unbekannter Code. Ordne ihn zu oder später am iPhone.{/if}
			</p>

			{#if p.vorschlaege.length > 0 || p.neuerName}
				<div class="chips" role="radiogroup" aria-label="Lebensmittel">
					{#each p.vorschlaege as v (v.id)}
						<button type="button" role="radio" aria-checked={wahl === v.id} class="chip treffziel" class:wahl={wahl === v.id} onclick={() => (wahl = v.id)}>{v.name}</button>
					{/each}
					{#if p.neuerName && !p.vorschlaege.some((v) => v.name.toLowerCase() === p.neuerName.toLowerCase())}
						<button type="button" role="radio" aria-checked={wahl === 'neu'} class="chip treffziel" class:wahl={wahl === 'neu'} onclick={() => (wahl = 'neu')}>+ Neu: {p.neuerName}</button>
					{/if}
				</div>

				<div class="einstellung">
					<span class="beschriftung">Ein Scan zählt als</span>
					<div class="stepper">
						<button type="button" aria-label="Weniger" disabled={z_menge <= schritt_fuer(z_einheit)} onclick={() => (z_menge = Math.max(schritt_fuer(z_einheit), z_menge - schritt_fuer(z_einheit)))}><Symbol name="minus" groesse="1em" /></button>
						<span class="trenner" aria-hidden="true"></span>
						<button type="button" aria-label="Mehr" onclick={() => (z_menge = z_menge + schritt_fuer(z_einheit))}><Symbol name="plus" groesse="1em" /></button>
					</div>
					<span class="wert ziffern">{zahl_zeigen(z_menge)}</span>
					<div class="chips eng" role="radiogroup" aria-label="Einheit">
						{#each einheiten_fuer(z_einheit) as e (e)}
							<button type="button" role="radio" aria-checked={z_einheit === e} class="chip treffziel" class:wahl={z_einheit === e} onclick={() => (z_einheit = e)}>{einheit_fuer(z_menge, e)}</button>
						{/each}
					</div>
				</div>
				{#if p.inhaltImCode}
					<p class="klein">Im Code stehen {menge_zeigen(p.inhaltImCode.menge, p.inhaltImCode.einheit)}. In g oder kg (ml oder l) bucht jeder Scan, was auf seinem Etikett steht.</p>
				{/if}
				<div class="einstellung">
					<span class="beschriftung">Ort, wenn neu</span>
					<div class="chips eng" role="radiogroup" aria-label="Ort">
						{#each data.orte as o (o.schluessel)}
							<button type="button" role="radio" aria-checked={z_ort === o.schluessel} class="chip treffziel" class:wahl={z_ort === o.schluessel} onclick={() => (z_ort = o.schluessel)}>{o.name}</button>
						{/each}
					</div>
				</div>
			{/if}

			{#if anzeige.fehler}<p class="fehler" role="alert">{anzeige.fehler}</p>{/if}

			<div class="fuss">
				{#if p.vorschlaege.length > 0 || p.neuerName}
					<button type="button" class="knopf treffziel voll" disabled={!wahl} onclick={zuordnen}>Zuordnen und buchen</button>
				{/if}
				<button type="button" class="knopf treffziel" onclick={spaeter}>Später zuordnen</button>
				<span class="klein">landet im Eingang des Vorrats</span>
			</div>
		</section>
	{:else}
		<div class="rumpf">
			<section class="karte schild" aria-live="polite">
				{#if anzeige?.art === 'gebucht'}
					{@const b = anzeige.buchung}
					{@const z = zustand_bestimmen(b.jetzt, b.mindestmenge)}
					{#if b.produktId && b.foto}
						<div class="karten-foto"><ProduktFoto produktId={b.produktId} foto={b.foto} groesse={132} quelle_zeigen /></div>
					{/if}
					<p class="name">{b.name}</p>
					<p class="zeile">
						<span class="zahl ziffern" class:weg={b.zurueckgenommen}>{gross(b)}</span>
						<span class="jetzt">jetzt {menge_zeigen(b.jetzt, b.einheit)}</span>
					</p>
					{#if b.mindestmenge}
						<span class="balken" role="meter" aria-valuenow={b.jetzt} aria-valuemin="0" aria-valuemax={b.mindestmenge * 2} aria-label="Füllstand {b.name}">
							<span class="fuellung {z.zustand}" style="width: {z.anteil * 100}%"></span>
						</span>
					{/if}
					{#if anzeige.hinweis}<p class="meldung">{anzeige.hinweis}</p>{:else if z.wort}<p class="meldung {z.zustand}">{z.wort}</p>{/if}
					{@const hm = b.zurueckgenommen ? null : haltbar_meldung(b, (n) => menge_zeigen(n, b.einheit))}
					{#if hm?.warnung}<p class="haltbar-warnung" class:abgelaufen={hm.stufe === 'abgelaufen'}>{hm.warnung}</p>{/if}
					{#if hm?.aelter}<p class="meldung knapp">{hm.aelter}</p>{/if}
					{#if hm?.datum}<p class="haltbar-datum">{hm.datum}</p>{/if}
					{#if !b.zurueckgenommen}
						<div class="fuss">
							<div class="stepper">
								<button type="button" aria-label="Einer weniger" disabled={b.anzahl <= 1 || !b.jeScan} onclick={() => anzahl_setzen(b, b.anzahl - 1)}><Symbol name="minus" groesse="1em" /></button>
								<span class="trenner" aria-hidden="true"></span>
								<button type="button" aria-label="Einer mehr" disabled={!b.jeScan} onclick={() => anzahl_setzen(b, b.anzahl + 1)}><Symbol name="plus" groesse="1em" /></button>
							</div>
							<span class="klein">Menge</span>
							<button type="button" class="knopf treffziel" onclick={() => rueckgaengig(b)}>Rückgängig</button>
							{#if b.produktId}
								<button type="button" class="textknopf treffziel" onclick={() => falsches_produkt(b)}>Falsches Produkt?</button>
							{/if}
						</div>
					{/if}
				{:else if anzeige?.art === 'meldung'}
					<div class="ruhe">
						<p class="gross {anzeige.farbe}">{anzeige.titel}</p>
						<p class="klein">{anzeige.text}</p>
						{#if anzeige.nochmal}
							{@const n = anzeige.nochmal}
							<button type="button" class="knopf treffziel" onclick={() => trotzdem_entnehmen(n)}>Trotzdem entnehmen</button>
						{/if}
					</div>
				{:else}
					<div class="ruhe">
						<Symbol name="vorrat" groesse="2.2em" />
						{#if im_runde}
							<p class="gross">Zum Einräumen scannen</p>
							<p class="klein">Jedes Stück einmal scannen. Die Runde endet nach 2 Minuten Ruhe oder mit „Fertig“.</p>
						{:else}
							<p class="gross">Zum Entnehmen scannen</p>
							<p class="klein">Einräumen startet von selbst, sobald du etwas scannst, das gerade eingekauft wurde.</p>
							<button type="button" class="knopf treffziel" onclick={runde_starten}><Symbol name="pfeil-runter" groesse="1.1em" /> Einräumen starten</button>
						{/if}
					</div>
				{/if}
			</section>

			<section class="liste-r" aria-labelledby="liste-titel">
				{#if im_runde && runde}
					<h2 id="liste-titel">Diese Runde · {runde_teile} {runde_teile === 1 ? 'Teil' : 'Teile'}</h2>
					<ul>
						{#each runde.teile as t (t.id)}
							<li><span>{t.name}</span><span class="ziffern">{kurz(t.menge, t.einheit)}</span></li>
						{/each}
					</ul>
					<div class="fuss">
						<span class="klein">Endet nach {rest_runde > 60 ? '2 Min.' : `${rest_runde} s`} Ruhe</span>
						<button type="button" class="knopf treffziel voll" onclick={runde_beenden}>Fertig</button>
					</div>
				{:else}
					<h2 id="liste-titel">Zuletzt</h2>
					{#if data.zuletzt.length === 0}
						<p class="klein">Noch nichts gebucht.</p>
					{/if}
					<ul>
						{#each data.zuletzt as z (z.id)}
							<li>
								{#if z.produktId && z.foto}<ProduktFoto produktId={z.produktId} foto={z.foto} groesse={32} />{/if}
								<span class="z-text">{z.name}<span class="z">{wann(z.zeitpunkt)}</span></span>
								<span class="ziffern">{kurz(z.menge, z.einheit)}</span>
							</li>
						{/each}
					</ul>
					{#if data.eingang > 0}
						<p class="klein eingang">
							{#if data.gekoppelt}
								{data.eingang} {data.eingang === 1 ? 'Scan wartet' : 'Scans warten'} im Eingang, zuordnen am iPhone im Vorrat
							{:else}
								<a href={pfad('/vorrat')}>{data.eingang} {data.eingang === 1 ? 'Scan wartet' : 'Scans warten'} im Eingang</a>
							{/if}
						</p>
					{/if}
				{/if}
			</section>
		</div>
	{/if}

	<footer class="unten">
		<a href={pfad('/vorrat/station/karte')}>Befehlskarte und Prüfbogen drucken</a>
		{#if dev}<span>· Entwickeln: Tippen mit Enter gilt als Scan</span>{/if}
	</footer>
</div>

<style>
	.station {
		position: relative;
		flex: 1;
		display: flex;
		flex-direction: column;
		min-height: 100dvh;
		padding: max(var(--raum-3), env(safe-area-inset-top)) max(var(--raum-4), env(safe-area-inset-right))
			max(var(--raum-3), env(safe-area-inset-bottom)) max(var(--raum-4), env(safe-area-inset-left));
		gap: var(--raum-3);
		-webkit-user-select: none;
		user-select: none;
	}

	/* Rückmeldung über die ganze Fläche: Farbe, die abklingt. */
	.station::after {
		content: '';
		position: fixed;
		inset: 0;
		pointer-events: none;
		opacity: 0;
		background: transparent;
	}
	.blitz-gut::after { background: var(--schwere-behoben-flaeche); animation: blitz 0.9s ease-out; }
	.blitz-akzent::after { background: var(--akzent); animation: blitz 0.9s ease-out; }
	.blitz-knapp::after { background: var(--schwere-warnung-flaeche); animation: blitz 0.9s ease-out; }
	.blitz-leer::after { background: var(--schwere-kritisch-flaeche); animation: blitz 0.9s ease-out; }
	@keyframes blitz {
		from { opacity: 0.35; }
		to { opacity: 0; }
	}
	@media (prefers-reduced-motion: reduce) {
		@keyframes blitz {
			from { opacity: 0.25; }
			80% { opacity: 0.25; }
			to { opacity: 0; }
		}
	}

	.leiste {
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--raum-4) var(--raum-2);
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding-bottom: var(--raum-2);
		border-bottom: 0.5px solid var(--linie);
	}
	.leiste .rest { flex: 1; }
	.zurueck {
		display: inline-flex;
		align-items: center;
		gap: 4px;
		color: var(--akzent);
		text-decoration: none;
		font-size: var(--unterzeile);
		padding-right: var(--raum-2);
	}
	/* Luft im Raster des Symbols wieder wegnehmen, wie in ZurueckLeiste. */
	.winkel {
		display: inline-flex;
		margin: 0 -0.3em 0 -0.4em;
	}
	.modus {
		border-radius: var(--radius-rund);
		padding: 4px 12px;
		font-weight: 600;
		background: var(--ruhend);
		color: var(--text);
	}
	.modus.ein {
		background: color-mix(in srgb, var(--schwere-behoben) 14%, transparent);
		color: var(--schwere-behoben);
	}
	.modus.faktor {
		background: var(--akzent-leise);
		color: var(--akzent);
	}
	.modus.fehlt {
		background: var(--schwere-kritisch-leise);
		color: var(--schwere-kritisch);
	}
	.leistenknopf {
		border: none;
		background: none;
		color: var(--akzent);
		font-size: var(--fussnote);
		cursor: pointer;
	}

	.hand {
		display: flex;
		gap: var(--raum-2);
	}
	.hand input {
		flex: 1;
		min-height: var(--treffflaeche);
		border-radius: var(--radius-rund);
		border: 0.5px solid var(--linie-stark);
		background: var(--flaeche);
		padding: 0 var(--raum-4);
		font-size: var(--koerper);
		-webkit-user-select: text;
		user-select: text;
	}

	.rumpf {
		flex: 1;
		display: grid;
		grid-template-columns: 1.45fr 1fr;
		gap: var(--raum-4);
		min-height: 0;
	}
	@media (max-width: 640px) {
		.rumpf { grid-template-columns: 1fr; }
	}

	.karte,
	.zuordnen {
		background: var(--flaeche);
		border-radius: var(--radius);
		padding: var(--raum-4) var(--raum-5);
		display: flex;
		flex-direction: column;
		min-height: 15rem;
	}
	.zuordnen { flex: 1; gap: var(--raum-2); }

	.name { font-size: var(--titel-3); font-weight: 600; margin: 0; }
	.zeile { display: flex; align-items: baseline; gap: var(--raum-3); margin: var(--raum-1) 0; }
	.zahl { font-size: 3.4rem; font-weight: 600; line-height: 1.05; }
	.zahl.weg { text-decoration: line-through; color: var(--text-dritt); }
	.jetzt { font-size: var(--unterzeile); color: var(--text-zweit); }
	.meldung { font-size: var(--unterzeile); margin: var(--raum-1) 0 var(--raum-2); }
	/* Haltbarkeit nach dem Scan (styr-intern #84) */
	.haltbar-warnung { font-size: var(--unterzeile); font-weight: 600; color: var(--schwere-warnung); margin: var(--raum-1) 0 0; }
	.haltbar-warnung.abgelaufen { font-size: 1.6em; color: var(--schwere-kritisch); }
	.haltbar-datum { font-size: var(--unterzeile); color: var(--text-zweit); margin: var(--raum-1) 0 var(--raum-2); }
	.karte:has(.haltbar-warnung.abgelaufen) { box-shadow: inset 0 0 0 3px var(--schwere-kritisch-flaeche); }
	.meldung.knapp { color: var(--schwere-warnung); }
	.meldung.leer { color: var(--schwere-kritisch); }

	.balken {
		display: block;
		height: 6px;
		border-radius: var(--radius-rund);
		background: var(--ruhend);
		overflow: hidden;
		margin: var(--raum-1) 0 var(--raum-2);
		max-width: 16rem;
	}
	.fuellung { display: block; height: 100%; border-radius: var(--radius-rund); }
	.fuellung.gut { background: var(--schwere-behoben-flaeche); }
	.fuellung.knapp { background: var(--schwere-warnung-flaeche); }
	.fuellung.leer { background: var(--schwere-kritisch-flaeche); }

	.fuss {
		margin-top: auto;
		display: flex;
		align-items: center;
		flex-wrap: wrap;
		gap: var(--raum-4) var(--raum-3);
		padding-top: var(--raum-3);
	}

	.ruhe {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: var(--raum-2);
		color: var(--text-dritt);
	}
	.ruhe .gross { font-size: var(--titel-2, 1.4rem); font-weight: 600; color: var(--text); margin: var(--raum-2) 0 0; }
	.ruhe .gross.knapp { color: var(--schwere-warnung); }
	.ruhe .gross.leer { color: var(--schwere-kritisch); }
	.ruhe .gross.akzent { color: var(--akzent); }
	.ruhe .klein { max-width: 22rem; margin-bottom: var(--raum-2); }

	.klein { font-size: var(--fussnote); color: var(--text-zweit); margin: 0; }
	.packung { font-weight: 400; color: var(--text-zweit); }
	.zuordnen h1 { font-size: var(--titel-3); margin: 0; }

	.liste-r h2 {
		font-size: var(--kopfzeile);
		font-weight: 600;
		color: var(--text);
		margin: 0 0 var(--raum-1);
	}
	.liste-r { display: flex; flex-direction: column; min-height: 0; }
	.liste-r ul { list-style: none; margin: 0; padding: 0; overflow: auto; }
	.liste-r li {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-2);
		padding: var(--raum-2) 0;
		border-bottom: 0.5px solid var(--linie);
		font-size: var(--unterzeile);
	}
	.liste-r .z { color: var(--text-dritt); font-size: var(--fussnote); margin-left: var(--raum-2); }
	.liste-r .z-text { flex: 1; min-width: 0; }
	/* Produktfotos (2026-12-06) */
	.karten-foto { display: flex; justify-content: center; margin-bottom: var(--raum-3); }
	.neu-kopf { display: flex; align-items: center; gap: var(--raum-4); }
	.eingang { margin-top: var(--raum-3); }
	.eingang a { color: var(--akzent); }

	.chips { display: flex; flex-wrap: wrap; gap: var(--raum-4) var(--raum-2); margin: var(--raum-2) 0; }
	.chips.eng { margin: 0; }
	.chip {
		min-width: 36px;
		padding: 0 var(--raum-3);
		border-radius: var(--radius-rund);
		border: 1px solid var(--linie-stark);
		background: var(--flaeche);
		color: var(--text);
		font-size: var(--unterzeile);
		cursor: pointer;
	}
	.chip.wahl {
		border: 1.5px solid var(--akzent);
		color: var(--akzent);
		background: var(--akzent-leise);
		font-weight: 600;
	}
	.einstellung { display: flex; align-items: center; flex-wrap: wrap; gap: var(--raum-2) var(--raum-3); margin: var(--raum-2) 0; }
	.beschriftung { font-size: var(--fussnote); color: var(--text-zweit); min-width: 8.5rem; }
	.wert { font-size: var(--koerper); font-weight: 600; min-width: 3rem; }

	.stepper {
		display: flex;
		align-items: center;
		height: 36px;
		border-radius: var(--radius-rund);
		background: var(--ruhend);
		overflow: hidden;
	}
	.stepper button {
		display: grid;
		place-items: center;
		padding: 0;
		width: 48px;
		height: 36px;
		border: none;
		background: none;
		color: var(--text);
		font-size: 1.3rem;
		cursor: pointer;
	}
	.stepper button:disabled { color: var(--text-dritt); cursor: default; }
	.stepper .trenner { width: 1px; height: 20px; background: var(--linie-stark); }

	.knopf {
		border: none;
		border-radius: var(--radius-rund);
		padding: 0 var(--raum-4);
		font-size: var(--unterzeile);
		font-weight: 600;
		color: var(--akzent);
		background: var(--akzent-leise);
		cursor: pointer;
		white-space: nowrap;
	}
	.knopf.voll { background: var(--akzent); color: var(--text-auf-akzent); }
	.knopf:disabled { opacity: 0.45; cursor: default; }
	.textknopf {
		border: none;
		background: none;
		color: var(--akzent);
		font-size: var(--fussnote);
		cursor: pointer;
	}
	.fehler { color: var(--schwere-kritisch); font-size: var(--unterzeile); margin: 0; }
	.ziffern { font-variant-numeric: tabular-nums; }

	.unten {
		font-size: var(--bildunterschrift, 0.75rem);
		color: var(--text-dritt);
	}
	.unten a { color: var(--text-zweit); }
</style>
