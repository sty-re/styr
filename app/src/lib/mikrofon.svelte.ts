/**
 * Das Mikrofon im Rezepteditor: aufnehmen, Pegel zeigen, abbrechen. Was
 * aus der Aufnahme wird, entscheidet der Editor. Im Gerät bleibt nichts
 * davon.
 *
 * Über http gibt der Browser kein Mikrofon her, dann sagt es das.
 */

/** Danach ist von selbst Schluss. Länger erzählt niemand am Stück, und der Anbieter nimmt es nicht. */
export const HOECHSTENS_S = 300;
const BALKEN = 28;
const TAKT_MS = 90;
const FORMATE = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/ogg;codecs=opus'];

export class Mikrofon {
	/** `fragt`: Der Browser fragt nach der Erlaubnis. */
	zustand = $state<'aus' | 'fragt' | 'hoert'>('aus');
	sekunden = $state(0);
	/** Die letzten Lautstärken, 0 bis 1, die neueste hinten. */
	pegel = $state<number[]>(Array(BALKEN).fill(0));

	#strom: MediaStream | null = null;
	#recorder: MediaRecorder | null = null;
	#ton: AudioContext | null = null;
	#uhr: ReturnType<typeof setInterval> | undefined;
	#lauf = 0;
	#von_selbst: () => void;

	/** `von_selbst` läuft, wenn die Höchstdauer erreicht ist. */
	constructor(von_selbst: () => void) {
		this.#von_selbst = von_selbst;
	}

	/** Beginnt. Gibt einen Satz zurück, wenn es nicht geht. */
	async beginnen(): Promise<string | null> {
		if (this.zustand !== 'aus') return null;
		if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined')
			return isSecureContext ? 'Dieser Browser kann kein Mikrofon benutzen.' : 'Das Mikrofon gibt der Browser nur über https frei.';
		const lauf = ++this.#lauf;
		this.zustand = 'fragt';
		let strom: MediaStream;
		try {
			strom = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
		} catch (f) {
			if (lauf === this.#lauf) this.zustand = 'aus';
			const art = f instanceof DOMException ? f.name : '';
			return art === 'NotAllowedError' ? 'Styr darf das Mikrofon nicht benutzen. Das lässt sich in den Einstellungen des Browsers ändern.' : art === 'NotFoundError' ? 'Hier ist kein Mikrofon.' : 'Das Mikrofon lässt sich gerade nicht benutzen.';
		}
		// Inzwischen abgebrochen.
		if (lauf !== this.#lauf) {
			strom.getTracks().forEach((t) => t.stop());
			return null;
		}
		this.#strom = strom;
		const mimeType = FORMATE.find((f) => MediaRecorder.isTypeSupported(f));
		this.#recorder = new MediaRecorder(strom, { ...(mimeType ? { mimeType } : {}), audioBitsPerSecond: 48_000 });
		this.#recorder.start();
		this.sekunden = 0;
		this.pegel = Array(BALKEN).fill(0);
		this.zustand = 'hoert';
		this.#mitmessen(strom);
		return null;
	}

	#mitmessen(strom: MediaStream) {
		const beginn = Date.now();
		let messen = () => 0;
		try {
			const ton = (this.#ton = new AudioContext());
			const analyse = ton.createAnalyser();
			analyse.fftSize = 512;
			ton.createMediaStreamSource(strom).connect(analyse);
			const werte = new Uint8Array(analyse.fftSize);
			messen = () => {
				analyse.getByteTimeDomainData(werte);
				const mittel = Math.sqrt(werte.reduce((s, w) => s + ((w - 128) / 128) ** 2, 0) / werte.length);
				return Math.min(1, mittel * 5);
			};
		} catch {
			// Ohne Pegel geht es auch.
		}
		this.#uhr = setInterval(() => {
			this.sekunden = Math.floor((Date.now() - beginn) / 1000);
			this.pegel = [...this.pegel.slice(1), messen()];
			if (this.sekunden >= HOECHSTENS_S) this.#von_selbst();
		}, TAKT_MS);
	}

	/** Manche Browser lassen die Messung erst nach dem Loslassen zu. */
	losgelassen() {
		void this.#ton?.resume().catch(() => {});
	}

	/** Hört auf und gibt die Aufnahme zurück, null, wenn nichts darauf ist. */
	async fertig(): Promise<Blob | null> {
		const r = this.#recorder;
		if (this.zustand !== 'hoert' || !r) {
			this.abbrechen();
			return null;
		}
		const teile: Blob[] = [];
		const zu = new Promise<void>((f) => (r.onstop = () => f()));
		r.ondataavailable = (e) => void (e.data.size > 0 && teile.push(e.data));
		if (r.state !== 'inactive') r.stop();
		else r.onstop?.(new Event('stop'));
		await zu;
		this.#aufraeumen();
		return teile.length > 0 ? new Blob(teile, { type: r.mimeType || teile[0].type || 'audio/webm' }) : null;
	}

	abbrechen() {
		if (this.#recorder && this.#recorder.state !== 'inactive') this.#recorder.stop();
		this.#aufraeumen();
	}

	#aufraeumen() {
		this.#lauf++;
		clearInterval(this.#uhr);
		this.#strom?.getTracks().forEach((t) => t.stop());
		void this.#ton?.close().catch(() => {});
		this.#strom = this.#recorder = this.#ton = null;
		this.zustand = 'aus';
	}
}
