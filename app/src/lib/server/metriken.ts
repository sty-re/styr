/**
 * Zahlen von Styr im Textformat von Prometheus (2026-12-04, aus der Torterei
 * übernommen). Zwei Wege, einer genügt, sonst steht alles doppelt da:
 *
 * - Styr schickt sie jede Minute an `METRIK_URL`, z. B.
 *   http://victoriametrics:8428/api/v1/import/prometheus. Leer = aus.
 * - Prometheus holt sie unter `/metrics` ab, mit Schlüssel (hooks.server.ts).
 *
 * Nur Zahlen. Keine Namen von Lebensmitteln, Aufgaben oder Personen in
 * Labels: Metriken landen in Dashboards und Backups, wo niemand den
 * Inhalt der Familien-App erwartet.
 *
 * "Heute" ist der Kalendertag in Europe/Berlin (TZ im Container).
 * Fälligkeit und Haltbarkeit liegen als UTC-Mitternacht des gemeinten
 * Tages in der Datenbank (termine.ts), verglichen wird deshalb mit der
 * UTC-Mitternacht des heutigen Berliner Tages.
 */
import { eq, isNotNull, sql, type SQL } from 'drizzle-orm';
import { METRIK_URL } from '$app/env/private';
import { db } from './db';
import { stationen_an } from './station_geraet';
import { zuhoerende } from './live';
import {
	benutzer,
	einkaufsposten,
	essensplan,
	lebensmittel,
	pushAnmeldung,
	rezept,
	scanEingang,
	station,
	vorrat
} from './db/schema';

export type Reihe = { name: string; hilfe: string; labels?: Record<string, string>; wert: number };

const TAG = 86_400_000;
/**
 * Zeitpunkt als Parameter in rohem SQL. postgres.js (Betrieb) nimmt hier
 * kein `Date` an, PGlite (Tests) schon – deshalb ISO-Text mit Cast.
 */
const zeit = (d: Date) => sql`${d.toISOString()}::timestamptz`;
const anzahl = (bedingung?: SQL) =>
	(bedingung ? sql`count(*) filter (where ${bedingung})` : sql`count(*)`).mapWith(Number);

/** UTC-Mitternacht des Kalendertags von `jetzt` in der Zeitzone des Prozesses. */
export function tag_schluessel(jetzt: Date) {
	return new Date(Date.UTC(jetzt.getFullYear(), jetzt.getMonth(), jetzt.getDate()));
}

export async function sammeln(jetzt = new Date()): Promise<Reihe[]> {
	const tag = tag_schluessel(jetzt);
	const in7_tag = new Date(tag.getTime() + 7 * TAG);
	const heute = zeit(tag);
	const in3 = zeit(new Date(tag.getTime() + 3 * TAG));
	const heute_iso = tag.toISOString().slice(0, 10);
	const in7_iso = in7_tag.toISOString().slice(0, 10);

	const [liste] = await db
		.select({
			offen: anzahl(sql`not ${einkaufsposten.erledigt}`),
			im_wagen: anzahl(sql`${einkaufsposten.erledigt}`),
			frei: anzahl(sql`${einkaufsposten.lebensmittelId} is null`)
		})
		.from(einkaufsposten);

	const [v] = await db
		.select({
			posten: anzahl(),
			leer: anzahl(sql`${vorrat.menge} <= 0`),
			knapp: anzahl(
				sql`${vorrat.menge} > 0 and ${vorrat.mindestmenge} > 0 and ${vorrat.menge} < ${vorrat.mindestmenge}`
			),
			abgelaufen: anzahl(sql`${vorrat.haltbarBis} < ${heute}`),
			bald: anzahl(sql`${vorrat.haltbarBis} >= ${heute} and ${vorrat.haltbarBis} < ${in3}`)
		})
		.from(vorrat);

	const [plan] = await db
		.select({ naechste_7_tage: anzahl(sql`${essensplan.datum} >= ${heute_iso} and ${essensplan.datum} < ${in7_iso}`) })
		.from(essensplan);
	// Kein "aktiv in 7 Tagen": zuletzt_gesehen_am schreibt nur die Anmeldung.
	const [b] = await db.select({ gesamt: anzahl() }).from(benutzer);
	const [r] = await db.select({ n: anzahl() }).from(rezept).where(eq(rezept.entwurf, false));
	const [l] = await db.select({ n: anzahl() }).from(lebensmittel);
	const [p] = await db.select({ n: anzahl() }).from(pushAnmeldung);
	const [eingang] = await db.select({ n: anzahl() }).from(scanEingang);

	/*
	 * Scanstationen (styr-intern #75): je gekoppeltem Gerät die Sekunden seit
	 * dem letzten Lebenszeichen, nur mit STATIONEN=an (sonst meldet sich
	 * keine und würde nur scheinbar schweigen). Der Name der Station ist ein
	 * Gerätename, kein Inhalt der Familien-App, und darf ins Label.
	 * Nicht gekoppelte Stationen erscheinen nicht – nichts, was schweigen
	 * könnte. Ein Gerät, das sich nach dem Koppeln nie gemeldet hat,
	 * zählt ab dem Koppeln.
	 */
	const stationen = stationen_an()
		? await db
				.select({ name: station.name, zuletzt: station.zuletztGesehen, gekoppelt: station.gekoppeltAm })
				.from(station)
				.where(isNotNull(station.schluesselHash))
		: [];
	const stations_reihen: Reihe[] = stationen.map((s) => {
		const seit = (s.zuletzt ?? s.gekoppelt)?.getTime() ?? jetzt.getTime();
		return {
			name: 'styr_station_sekunden_seit_lebenszeichen',
			hilfe: 'Sekunden seit dem letzten Lebenszeichen einer gekoppelten Scanstation',
			labels: { station: s.name },
			wert: Math.max(0, Math.floor((jetzt.getTime() - seit) / 1000))
		};
	});

	return [
		{ name: 'styr_liste_offen', hilfe: 'Posten auf der Einkaufsliste', wert: liste.offen },
		{ name: 'styr_liste_im_wagen', hilfe: 'Abgehakte Posten (Im Wagen)', wert: liste.im_wagen },
		{ name: 'styr_liste_freitext', hilfe: 'Posten ohne Lebensmittel (Freitext)', wert: liste.frei },
		{ name: 'styr_vorrat_posten', hilfe: 'Posten im Vorrat', wert: v.posten },
		{ name: 'styr_vorrat_leer', hilfe: 'Vorratsposten mit Menge 0', wert: v.leer },
		{ name: 'styr_vorrat_knapp', hilfe: 'Vorratsposten unter der Mindestmenge', wert: v.knapp },
		{ name: 'styr_vorrat_abgelaufen', hilfe: 'Vorratsposten über das Haltbarkeitsdatum', wert: v.abgelaufen },
		{ name: 'styr_vorrat_bald_ablaufend', hilfe: 'Haltbar bis in den nächsten 3 Tagen', wert: v.bald },
		{ name: 'styr_essensplan_naechste_7_tage', hilfe: 'Geplante Essen ab heute für 7 Tage', wert: plan.naechste_7_tage },
		{ name: 'styr_rezepte', hilfe: 'Rezepte', wert: r.n },
		{ name: 'styr_lebensmittel', hilfe: 'Lebensmittel (Stammdaten)', wert: l.n },
		{ name: 'styr_push_geraete', hilfe: 'Geräte mit Mitteilungen', wert: p.n },
		{ name: 'styr_live_verbindungen', hilfe: 'Offene Seiten mit Live-Abgleich', wert: zuhoerende() },
		{ name: 'styr_scan_eingang_wartend', hilfe: 'Scans im Eingang, die noch zugeordnet werden müssen', wert: eingang.n },
		{ name: 'styr_stationen_gekoppelt', hilfe: 'Gekoppelte Scanstationen', wert: stationen.length },
		...stations_reihen,
		{ name: 'styr_benutzer', hilfe: 'Benutzer, die sich je angemeldet haben', wert: b.gesamt },
		{ name: 'styr_metriken_zeitstempel', hilfe: 'Unix-Zeit dieser Meldung (Frische für Alarme)', wert: Math.floor(jetzt.getTime() / 1000) }
	];
}

const label_wert = (w: string) => w.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/"/g, '\\"');

/** Prometheus-Textformat. */
export function als_text(reihen: Reihe[]): string {
	const zeilen: string[] = [];
	const gesehen = new Set<string>();
	for (const r of reihen) {
		if (!gesehen.has(r.name)) {
			gesehen.add(r.name);
			zeilen.push(`# HELP ${r.name} ${r.hilfe}`, `# TYPE ${r.name} gauge`);
		}
		const l = Object.entries(r.labels ?? {})
			.map(([k, v]) => `${k}="${label_wert(v)}"`)
			.join(',');
		zeilen.push(`${r.name}${l ? `{${l}}` : ''} ${Number.isFinite(r.wert) ? r.wert : 0}`);
	}
	return zeilen.join('\n') + '\n';
}

/** `http://name:passwort@server/…` nimmt `fetch` nicht an und schriebe das Passwort in seine Fehlermeldung. */
export function metrik_ziel(adresse: string): { url: string; kopf: Record<string, string> } {
	const u = new URL(adresse);
	// Ein loses % ist keine Kodierung, dann gilt es, wie es dasteht.
	const wer = [u.username, u.password].map((s) => (/%(?![\da-f]{2})/i.test(s) ? s : decodeURIComponent(s))).join(':');
	u.username = u.password = '';
	return { url: u.href, kopf: wer === ':' ? {} : { authorization: `Basic ${Buffer.from(wer).toString('base64')}` } };
}

export async function metriken_senden(): Promise<void> {
	if (!METRIK_URL) return;
	const { url, kopf } = metrik_ziel(METRIK_URL);
	const antwort = await fetch(url, {
		method: 'POST',
		headers: kopf,
		body: als_text(await sammeln()),
		signal: AbortSignal.timeout(8000)
	});
	if (!antwort.ok) throw new Error(`VictoriaMetrics antwortet ${antwort.status}`);
}

let zeitgeber: ReturnType<typeof setInterval> | undefined;
let letzter_fehler = '';

/** Jede Minute, gestartet im init-Hook. Fehler nur einmal je Art ins Log. */
export function metriken_starten(): void {
	if (zeitgeber || !METRIK_URL) return;
	const senden = () =>
		void metriken_senden().then(
			() => (letzter_fehler = ''),
			(e) => {
				const text = e instanceof Error ? e.message : String(e);
				if (text !== letzter_fehler) console.error('[metriken]', text);
				letzter_fehler = text;
			}
		);
	zeitgeber = setInterval(senden, 60_000);
	zeitgeber.unref?.();
	senden();
}

/** Stoppt den Metriken-Zeitgeber sauber beim Herunterfahren. */
export function metriken_stoppen(): void {
	if (!zeitgeber) return;
	clearInterval(zeitgeber);
	zeitgeber = undefined;
}
