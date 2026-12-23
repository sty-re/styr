<script lang="ts">
	/**
	 * Beim Aufnehmen sprechen statt tippen. Solange jemand spricht, steht
	 * hier die Sprechleiste statt der Knöpfe. Was gesagt wurde, deutet
	 * lib/gesprochen_deuten.ts. Ist es unsicher und ein Modell eingerichtet,
	 * zerlegt das es vorher in kurze Stücke.
	 */
	import { onMount } from 'svelte';
	import type { Aufnahmeleitung } from '#lib/aufnahme.svelte';
	import { gemeintes_gewicht, gesprochenes_deuten, type Umgebung } from '#lib/gesprochen_deuten';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import type { Hinweise } from '#lib/ki_hinweise.svelte';
	import { Mikrofon } from '#lib/mikrofon.svelte';
	import type { Scheitern } from '#lib/rezept_editor.svelte';
	import type { Lesewege } from '#lib/rezept_leitung';
	import Aktionsblatt from '../Aktionsblatt.svelte';
	import Sprechleiste from '../editor/Sprechleiste.svelte';

	let {
		leitung,
		wege,
		hinweise,
		lesen,
		bekannte,
		liegt,
		ongewogen,
		aktiv = $bindable()
	}: {
		leitung: Aufnahmeleitung;
		wege: Pick<Lesewege, 'verstehen' | 'zerlegen'>;
		hinweise: Hinweise;
		/** Ein Modell kann zerlegen, was der eigene Leser nicht versteht. */
		lesen: boolean;
		bekannte: readonly string[];
		/** Was gerade ruhig auf der Waage liegt. */
		liegt: Umgebung['liegt'];
		/** Das Gewicht ist eingetragen. */
		ongewogen: () => void;
		/** Es wird gesprochen oder aufgeschrieben. */
		aktiv: boolean;
	} = $props();

	const sagen = (text: string) => hinweis_zeigen({ text }, 5000);
	const mikrofon = new Mikrofon(sagen);
	let schreibt = $state.raw<AbortController | null>(null);
	/** Wohin es geht, und was danach geschieht. */
	let frage = $state.raw<{ nachricht: string; ja: () => void; knopf: string; tun: () => void } | null>(null);
	const erst_sagen = (knopf: string, tun: () => void) => void (frage = { ...hinweise.frage('sprache'), knopf, tun });
	$effect(() => {
		aktiv = mikrofon.zustand !== 'aus' || schreibt !== null;
	});

	/** Das Letzte, was beim Sprechen auf der Waage lag. */
	let dabei: Umgebung['liegt'] = null;
	$effect(() => {
		if (mikrofon.zustand === 'fragt') dabei = null;
		else if (mikrofon.zustand === 'hoert' && liegt) dabei = liegt;
	});

	export async function beginnen() {
		if (schreibt) return sagen('Das Letzte wird noch aufgeschrieben.');
		if (hinweise.muss('sprache')) return erst_sagen('Sprechen', () => void beginnen());
		const f = await mikrofon.beginnen();
		if (f) sagen(f);
	}
	/** Das System hat den Finger übernommen. Am Telefon tut das auch die Frage nach der Erlaubnis, dann sagt `loslassen`, wie es weitergeht. */
	export function weggenommen() {
		if (mikrofon.zustand === 'fragt') mikrofon.loslassen();
		else mikrofon.abbrechen();
	}
	/** Der Finger ist vom Knopf. Das Mikrofon ist danach immer aus. */
	export function loslassen() {
		const e = mikrofon.loslassen();
		if (e === 'da') void fertig();
		else if (e === 'zu_kurz') sagen('Zum Sprechen gedrückt halten, bis du fertig bist.');
	}

	const warum = (a: Scheitern) =>
		a.art === 'netz' ? 'Keine Verbindung. Tippen geht auch ohne.' : a.art === 'abgemeldet' ? 'Du bist nicht mehr angemeldet.' : a.art === 'fehlt' ? 'Dieses Rezept gibt es nicht mehr.' : a.fehler;

	async function fertig() {
		// Was jetzt auf der Waage liegt, ist gemeint, oder was beim Sprechen dort bestätigt wurde, nicht was nach dem Aufschreiben dort liegt.
		const gewicht = gemeintes_gewicht(liegt, dabei, leitung.lage.tara.nr);
		const ton = await mikrofon.fertig();
		if (ton === 'weg') return;
		if (ton === 'stumm') return sagen('Darauf war nichts zu hören.');
		await aufschreiben(ton, gewicht);
	}
	async function aufschreiben(ton: Blob, gewicht: Umgebung['liegt']) {
		const weg = (schreibt = new AbortController());
		try {
			const a = await wege.verstehen(ton, weg.signal);
			if (weg.signal.aborted) return;
			// Das Gesprochene ist noch hier und geht erst, wenn die Person die neuen Empfänger kennt.
			if (a.art === 'hinweis') return erst_sagen('Aufschreiben', () => void aufschreiben(ton, gewicht));
			if (a.art !== 'da') return sagen(warum(a));
			const deuten = (was: string | string[]) => gesprochenes_deuten(was, leitung.gezeigt, { liegt: gewicht, bekannte });
			let e = deuten(a.text);
			if (!e.sicher && !e.sagen && lesen) {
				const z = await wege.zerlegen(a.text, weg.signal);
				if (weg.signal.aborted) return;
				const mit = z.art === 'da' ? deuten(z.teile) : null;
				// Inzwischen kann die Waage oder jemand anderes etwas eingetragen haben: Gedeutet wird auf dem Stand von jetzt.
				e = mit && mit.handlungen.length > 0 && !mit.sagen ? mit : deuten(a.text);
			}
			if (leitung.lage.phase !== 'laeuft') return sagen('Die Aufnahme ist schon beendet.');
			for (const { id, handlung } of e.handlungen) {
				if (!leitung.tun(handlung, id)) return;
				if (handlung.art === 'wiegen') ongewogen();
			}
			if (e.sagen) sagen(e.sagen);
			else if (e.handlungen.length === 0) sagen(`„${a.text.slice(0, 80)}“: Das hat Styr nicht verstanden.`);
		} finally {
			if (schreibt === weg) schreibt = null;
		}
	}
	function abbrechen() {
		mikrofon.abbrechen();
		schreibt?.abort();
		schreibt = null;
	}
	// Nicht `onDestroy`: Das liefe auch auf dem Server, und dort gibt es kein Mikrofon.
	onMount(() => abbrechen);
</script>

{#if mikrofon.zustand !== 'aus' || schreibt}
	<Sprechleiste {mikrofon} buendig onfertig={fertig} onabbrechen={abbrechen} />
{/if}
<Aktionsblatt
	offen={frage !== null}
	nachricht={frage?.nachricht}
	aktionen={[
		{
			text: frage?.knopf ?? '',
			tun: () => {
				const f = frage;
				frage = null;
				f?.ja();
				f?.tun();
			}
		}
	]}
	onabbrechen={() => (frage = null)}
/>
