<script lang="ts">
	/**
	 * Beim Aufnehmen sprechen statt tippen. Solange jemand spricht, steht
	 * hier die Sprechleiste statt der Knöpfe. Was gesagt wurde, deutet
	 * lib/gesprochen_deuten.ts. Ist es unsicher und ein Modell eingerichtet,
	 * zerlegt das es vorher in kurze Stücke.
	 */
	import { onDestroy } from 'svelte';
	import type { Aufnahmeleitung } from '#lib/aufnahme.svelte';
	import { gesprochenes_deuten } from '#lib/gesprochen_deuten';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { Mikrofon } from '#lib/mikrofon.svelte';
	import type { Scheitern } from '#lib/rezept_editor.svelte';
	import type { Lesewege } from '#lib/rezept_leitung';
	import Aktionsblatt from '../Aktionsblatt.svelte';
	import Sprechleiste from '../editor/Sprechleiste.svelte';

	export type Wohin = { wohin: string | null; neu: boolean } | null;

	let {
		leitung,
		wege,
		sprache,
		lesen,
		bekannte,
		liegt,
		ongewogen,
		aktiv = $bindable()
	}: {
		leitung: Aufnahmeleitung;
		wege: Pick<Lesewege, 'verstehen' | 'zerlegen'>;
		/** Wohin das Gesprochene geht, und wohin sein Text, wenn ihn ein Modell zerlegt. */
		sprache: Wohin;
		lesen: Wohin;
		bekannte: readonly string[];
		/** Was gerade ruhig auf der Waage liegt, in g. */
		liegt: number | null;
		/** Das Gewicht ist eingetragen. */
		ongewogen: () => void;
		/** Es wird gesprochen oder aufgeschrieben. */
		aktiv: boolean;
	} = $props();

	const sagen = (text: string) => hinweis_zeigen({ text }, 5000);
	const mikrofon = new Mikrofon(() => void fertig());
	let schreibt = $state.raw<AbortController | null>(null);
	let fragt = $state(false);
	// svelte-ignore state_referenced_locally
	let gesagt = !sprache?.neu && !lesen?.neu;
	$effect(() => {
		aktiv = mikrofon.zustand !== 'aus' || schreibt !== null;
	});

	const nachricht = $derived.by(() => {
		if (!sprache?.wohin && !lesen?.wohin) return 'Was du sprichst, bleibt in deinem Netz.';
		const erst = sprache?.wohin ? `Was du sprichst, geht zum Aufschreiben an ${sprache.wohin}.` : 'Aufgeschrieben wird in deinem Netz.';
		return lesen?.wohin && lesen.wohin !== sprache?.wohin ? `${erst} Versteht Styr es nicht, geht der Text an ${lesen.wohin}.` : erst;
	});

	export async function beginnen() {
		if (!gesagt) return void (fragt = true);
		const f = await mikrofon.beginnen();
		if (f) sagen(f);
	}
	/** Der Finger ist weg. `lange`: Er lag so lange auf dem Knopf, dass Loslassen „Fertig“ heißt. */
	export function losgelassen(lange: boolean) {
		mikrofon.losgelassen();
		if (lange && mikrofon.zustand === 'hoert' && mikrofon.sekunden >= 1) void fertig();
	}

	const warum = (a: Scheitern) =>
		a.art === 'netz' ? 'Keine Verbindung. Tippen geht auch ohne.' : a.art === 'abgemeldet' ? 'Du bist nicht mehr angemeldet.' : a.art === 'fehlt' ? 'Dieses Rezept gibt es nicht mehr.' : a.fehler;

	async function fertig() {
		// Was jetzt auf der Waage liegt, ist gemeint, nicht was nach dem Aufschreiben dort liegt.
		const gewicht = liegt;
		const ton = await mikrofon.fertig();
		if (!ton) return sagen('Darauf war nichts zu hören.');
		const weg = (schreibt = new AbortController());
		try {
			const a = await wege.verstehen(ton, weg.signal);
			if (weg.signal.aborted) return;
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
	onDestroy(abbrechen);
</script>

{#if mikrofon.zustand !== 'aus' || schreibt}
	<Sprechleiste {mikrofon} buendig onfertig={fertig} onabbrechen={abbrechen} />
{/if}
<Aktionsblatt
	offen={fragt}
	{nachricht}
	aktionen={[
		{
			text: 'Sprechen',
			tun: () => {
				fragt = false;
				gesagt = true;
				void beginnen();
			}
		}
	]}
	onabbrechen={() => (fragt = false)}
/>
