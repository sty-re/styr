/**
 * Das Mikrofon im Rezepteditor und beim Aufnehmen: aufnehmen, Pegel
 * zeigen, abbrechen. Was aus der Aufnahme wird, entscheidet der Aufrufer.
 * Im Gerät bleibt nichts davon.
 *
 * **Es hört nur zu, solange jemand spricht und die Seite zu sehen ist.**
 * Loslassen, „Fertig“, Abbrechen, eine ausgeblendete oder gesperrte Seite
 * und ein Seitenwechsel geben das Mikrofon sofort frei. Eine Erlaubnis, die
 * erst danach kommt, beginnt nichts mehr. Auch wenn der Recorder unterwegs
 * scheitert, geht zuerst das Mikrofon aus (`#mikrofon_aus()`, im `finally`). Zurück kommt eine Aufnahme nur aus
 * `fertig()`, nie von selbst: Nach der Höchstdauer hält es an und wartet.
 *
 * Über http gibt der Browser kein Mikrofon her, dann sagt es das.
 */

/** Danach hält es an. Länger erzählt niemand am Stück, und der Anbieter nimmt es nicht. */
export const HOECHSTENS_S = 300;
/** Kürzer als ein Wort: Da hat jemand nur zu früh losgelassen. */
const KURZ_MS = 300;
/** So leise ist es nur ohne Ton, auch in einer stillen Küche rauscht ein Mikrofon lauter. */
const STUMM = 0.002;
const BALKEN = 28;
const TAKT_MS = 90;
const FORMATE = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];
/** So lange darf der Recorder für das letzte Stück brauchen. */
const LETZTES_MS = 3000;
const VERDECKT = 'Die Aufnahme endete, weil Styr nicht mehr zu sehen war.';
const GESTOERT = 'Die Aufnahme brach ab. Versuch es noch einmal.';
const GEHT_NICHT = 'Das Mikrofon lässt sich gerade nicht benutzen.';

export class Mikrofon {
	/** `fragt`: Der Browser fragt nach der Erlaubnis. `voll`: Die Höchstdauer ist erreicht, es hört nicht mehr zu. */
	zustand = $state<'aus' | 'fragt' | 'hoert' | 'voll'>('aus');
	sekunden = $state(0);
	/** Die letzten Lautstärken, 0 bis 1, die neueste hinten. */
	pegel = $state<number[]>(Array(BALKEN).fill(0));

	#strom: MediaStream | null = null;
	#recorder: MediaRecorder | null = null;
	#ton: AudioContext | null = null;
	#uhr: ReturnType<typeof setInterval> | undefined;
	#beginn = 0;
	/** Das Ende ist gewollt, der Recorder meldet es nur noch. */
	#hoert_auf = false;
	/** Das Lauteste bisher. null: Es ließ sich nichts messen. */
	#lautestes: number | null = null;
	#aufnahme: Promise<Blob | null> | null = null;
	/** Gibt heraus, was bis hierher aufgenommen ist, falls der Recorder sein Ende nie meldet. */
	#letztes: () => void = () => {};
	/** Jede Aufnahme hat ihre Nummer. Was mit einer alten zurückkommt, gilt nicht mehr. */
	#lauf = 0;
	/** Wer während der Frage nach der Erlaubnis losließ. */
	#losgelassen = -1;
	#unterbrochen: (satz: string) => void;

	/** `unterbrochen` bekommt einen Satz, wenn die Seite verschwand, der Recorder scheiterte oder das System das Mikrofon nahm. */
	constructor(unterbrochen: (satz: string) => void = () => {}) {
		this.#unterbrochen = unterbrochen;
	}

	/** Beginnt. Gibt einen Satz zurück, wenn es nicht geht. */
	async beginnen(): Promise<string | null> {
		if (this.zustand !== 'aus' || document.visibilityState === 'hidden') return null;
		if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
			return isSecureContext ? 'Dieser Browser kann kein Mikrofon benutzen.' : 'Das Mikrofon gibt der Browser nur über https frei.';
		const lauf = ++this.#lauf;
		this.zustand = 'fragt';
		document.addEventListener('visibilitychange', this.#verdeckt);
		window.addEventListener('pagehide', this.#gegangen);
		let strom: MediaStream;
		try {
			strom = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
		} catch (f) {
			if (lauf !== this.#lauf) return null;
			this.abbrechen();
			const art = f instanceof DOMException ? f.name : '';
			return art === 'NotAllowedError' ? 'Styr darf das Mikrofon nicht benutzen. Das lässt sich in den Einstellungen des Browsers ändern.' : art === 'NotFoundError' ? 'Hier ist kein Mikrofon.' : GEHT_NICHT;
		}
		// Inzwischen losgelassen, abgebrochen oder verdeckt.
		if (lauf !== this.#lauf) {
			strom.getTracks().forEach((t) => t.stop());
			return lauf === this.#losgelassen ? 'Das Mikrofon ist jetzt erlaubt. Zum Sprechen noch einmal gedrückt halten.' : null;
		}
		this.#strom = strom;
		try {
			const mimeType = FORMATE.find((f) => MediaRecorder.isTypeSupported(f));
			const r = (this.#recorder = new MediaRecorder(strom, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 48_000 }));
			const teile: Blob[] = [];
			r.ondataavailable = (e) => void (e.data.size > 0 && teile.push(e.data));
			this.#aufnahme = new Promise((fertig) => {
				const ende = () => fertig(teile.length > 0 ? new Blob(teile, { type: r.mimeType || teile[0].type || 'audio/webm' }) : null);
				r.onstop = () => {
					ende();
					// Niemand hat aufgehört: Dann war es das Gerät.
					if (lauf === this.#lauf) this.#gestoert();
				};
				r.onerror = () => {
					ende();
					if (lauf === this.#lauf) this.#gestoert();
				};
				this.#letztes = ende;
			});
			r.start();
		} catch {
			this.abbrechen();
			return GEHT_NICHT;
		}
		for (const t of strom.getTracks()) t.addEventListener('ended', () => void (lauf === this.#lauf && this.#gestoert()));
		this.sekunden = 0;
		this.pegel = Array(BALKEN).fill(0);
		this.#beginn = Date.now();
		this.#hoert_auf = false;
		this.#lautestes = null;
		this.zustand = 'hoert';
		this.#mitmessen(strom);
		return null;
	}

	#mitmessen(strom: MediaStream) {
		let messen = (): number | null => null;
		try {
			const ton = (this.#ton = new AudioContext());
			const analyse = ton.createAnalyser();
			analyse.fftSize = 512;
			ton.createMediaStreamSource(strom).connect(analyse);
			const werte = new Float32Array(analyse.fftSize);
			messen = () => {
				// Manche Browser lassen die Messung erst nach einem Klick zu. Bis dahin ist null nicht still.
				if (ton.state !== 'running') return null;
				analyse.getFloatTimeDomainData(werte);
				return Math.sqrt(werte.reduce((s, w) => s + w ** 2, 0) / werte.length);
			};
		} catch {
			// Ohne Pegel geht es auch.
		}
		this.#uhr = setInterval(() => {
			this.sekunden = Math.min(HOECHSTENS_S, Math.floor((Date.now() - this.#beginn) / 1000));
			const laut = messen();
			if (laut !== null) this.#lautestes = Math.max(this.#lautestes ?? 0, laut);
			this.pegel = [...this.pegel.slice(1), Math.min(1, (laut ?? 0) * 5)];
			if (this.sekunden < HOECHSTENS_S) return;
			this.#mikrofon_aus();
			this.zustand = 'voll';
		}, TAKT_MS);
	}

	/** Wer den Knopf gedrückt hielt, lässt los. `da`: `fertig()` holt die Aufnahme. Sonst ist das Mikrofon schon aus. */
	loslassen(): 'da' | 'zu_kurz' | 'nichts' {
		if (this.zustand === 'voll' || (this.zustand === 'hoert' && Date.now() - this.#beginn >= KURZ_MS)) return 'da';
		const war = this.zustand;
		if (war === 'fragt') this.#losgelassen = this.#lauf;
		this.abbrechen();
		return war === 'hoert' ? 'zu_kurz' : 'nichts';
	}

	/** Hört auf und gibt die Aufnahme zurück. `stumm`: nichts zu hören. `weg`: inzwischen abgebrochen, oder es lief keine. */
	async fertig(): Promise<Blob | 'stumm' | 'weg'> {
		const lauf = this.#lauf;
		if (!this.#aufnahme) {
			this.abbrechen();
			return 'weg';
		}
		this.#mikrofon_aus();
		const [letztes, zu_lang] = [this.#letztes, setTimeout(() => letztes(), LETZTES_MS)];
		const stumm = this.#lautestes !== null && this.#lautestes < STUMM;
		const ton = await this.#aufnahme.finally(() => clearTimeout(zu_lang));
		if (lauf !== this.#lauf) return 'weg';
		this.abbrechen();
		return !ton || stumm ? 'stumm' : ton;
	}

	/** Beendet alles, die Aufnahme ist weg. */
	abbrechen() {
		this.#lauf++;
		this.#mikrofon_aus();
		this.#recorder = this.#aufnahme = null;
		document.removeEventListener('visibilitychange', this.#verdeckt);
		window.removeEventListener('pagehide', this.#gegangen);
		this.zustand = 'aus';
	}

	/** Gibt das Mikrofon frei. Was aufgenommen ist, kommt noch als `#aufnahme`. */
	#mikrofon_aus() {
		clearInterval(this.#uhr);
		const [strom, ton] = [this.#strom, this.#ton];
		this.#strom = this.#ton = null;
		this.#hoert_auf = true;
		try {
			if (this.#recorder && this.#recorder.state !== 'inactive') this.#recorder.stop();
		} catch {
			// Er ist schon hinüber. Was da ist, ist da.
			this.#letztes();
		} finally {
			strom?.getTracks().forEach((t) => t.stop());
			void ton?.close().catch(() => {});
		}
	}

	#verdeckt = () => void (document.visibilityState === 'hidden' && this.#gegangen());
	// Nach der Höchstdauer hört niemand mehr zu, dann darf sie auf „Fertig“ warten.
	#gegangen = () => void ((this.zustand === 'fragt' || this.zustand === 'hoert') && this.#unterbrechen(VERDECKT));
	#gestoert = () => void (this.zustand === 'hoert' && !this.#hoert_auf && this.#unterbrechen(GESTOERT));
	#unterbrechen(satz: string) {
		this.abbrechen();
		this.#unterbrochen(satz);
	}
}
