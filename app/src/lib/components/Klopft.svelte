<script lang="ts">
	/**
	 * Es klopft: Pleje möchte sich verbinden (lib/server/klopfen.ts). Die Frage liegt im Rahmen und steht deshalb da, egal wo man Styr
	 * öffnet, meist nach einem Tipp auf die Mitteilung. Wer sie beiseite legt, wird zu dieser Zahl nicht noch einmal gefragt.
	 *
	 * Eine Leitung, die auf jeder Seite offen ist, hat Styr nicht. Deshalb fragt es nach: beim Öffnen, beim Zurückkommen, auch aus dem
	 * Fenster daneben, und wenn der Kanal einer Seite es meldet (lib/live.ts). Nicht über die Seitendaten: Die gemerkte Einkaufsliste fragte sonst ohne Netz noch
	 * nach Tagen.
	 */
	import { onMount, untrack } from 'svelte';
	import Klopfblatt from './Klopfblatt.svelte';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { ERLAUBT, TEXTE } from '#lib/klopfen';
	import { ES_KLOPFT } from '#lib/live';
	import { NAMEN } from '#lib/nachbar';
	import { aktion, neu_laden, offline } from '#lib/netz';
	import { pfad } from '#lib/pfad';
	import type { Gast } from '#lib/server/klopfen';

	/** So oft fragt es nach, solange die Frage dasteht: Vielleicht hat drüben jemand abgebrochen oder jemand anders schon geantwortet. */
	const FRAGEN_MS = 3000;
	/** So oft sieht es nach, ob wieder Platz ist, wenn gerade etwas anderes offen ist. */
	const SPAETER_MS = 800;
	/** Länger wartet es auf keine Antwort. */
	const FRIST_MS = 8000;

	let gaeste = $state<Gast[]>([]);
	/** Was gerade dasteht, auch noch beim Hinausfahren. */
	let frage = $state<Gast | null>(null);
	let offen = $state(false);
	let fertig = $state(false);
	let sendet = $state(false);
	/** Auf „Erlauben“ kam keine Antwort, und so sah der Stand dabei aus. Ist die Frage im nächsten weg, sagt der Server auch beim zweiten Mal, was daraus wurde. */
	let unklar: Gast[] | null = null;
	/** So oft fragt es nach einem Tipp von selbst. */
	const HOECHSTENS = 3;
	let nachgefragt = 0;
	/** Beiseitegelegt. */
	const weg = new Set<number>();

	async function nachsehen() {
		if (offline()) return;
		const r = await fetch(pfad('/einstellungen/verbindungen/klopfen?gaeste'), { redirect: 'manual', signal: AbortSignal.timeout(FRIST_MS) }).catch(() => null);
		const d = r?.ok ? ((await r.json().catch(() => null)) as { gaeste: Gast[] } | null) : null;
		if (d) gaeste = d.gaeste;
	}

	/* Solange eine Frage dasteht, tritt keine andere an ihre Stelle: „Erlauben“ träfe sonst die falsche App. Erst geht das Blatt ganz zu. */
	$effect(() => {
		if (offen) {
			if (sendet || fertig || gaeste.some((g) => g.nr === frage?.nr)) return;
			if (!unklar) offen = false;
			else if (unklar !== gaeste) untrack(() => void antworten('erlauben', true));
		} else if (!frage) {
			const naechste = gaeste.find((g) => !weg.has(g.nr));
			if (!naechste) return;
			// Nie mitten in einer Handlung, wie das Nachladen (lib/live.ts). Danach fragt es noch einmal, ob es noch klopft.
			const besetzt = () => document.querySelector('dialog[open]');
			if (besetzt()) {
				const uhr = setInterval(() => void (besetzt() || nachsehen()), SPAETER_MS);
				return () => clearInterval(uhr);
			}
			[frage, offen] = [naechste, true];
		}
	});

	onMount(() => {
		const da = () => void (document.visibilityState === 'visible' && nachsehen());
		da();
		document.addEventListener('visibilitychange', da);
		window.addEventListener('focus', da);
		window.addEventListener(ES_KLOPFT, da);
		return () => {
			document.removeEventListener('visibilitychange', da);
			window.removeEventListener('focus', da);
			window.removeEventListener(ES_KLOPFT, da);
		};
	});
	$effect(() => {
		if (!offen || fertig) return;
		const uhr = setInterval(() => void nachsehen(), FRAGEN_MS);
		return () => clearInterval(uhr);
	});

	async function antworten(was: 'erlauben' | 'ablehnen', von_selbst = false) {
		if (sendet || !frage) return;
		sendet = true;
		if (!von_selbst) nachgefragt = 0;
		const { app, nr } = frage;
		const schicken = () => aktion(`/einstellungen/verbindungen?/klopfen_${was}`, { app, nr: String(nr) });
		const ohne_antwort = (r: Awaited<ReturnType<typeof schicken>>) => was === 'erlauben' && !r.ok && !!r.netz;
		const steht_da = () => gaeste.some((g) => g.nr === nr);
		let r = await schicken();
		if (ohne_antwort(r)) {
			await nachsehen();
			// Nur die Antwort kam nicht an, die Frage ist vom Tisch. Was daraus wurde, sagt der Server auch beim zweiten Mal: Aufgemacht wird nur einmal.
			if (!steht_da()) r = await schicken();
		}
		// Kam auch der frische Stand nicht oder die zweite Antwort, fragt der Effekt oben beim nächsten.
		unklar = ohne_antwort(r) && nachgefragt++ < HOECHSTENS ? gaeste : null;
		sendet = false;
		if (!r.ok) hinweis_zeigen({ text: r.fehler }, 5000);
		else if (was === 'erlauben') fertig = true;
		else schliessen();
		// Ging es nicht, bleibt die Frage, solange der Server sie noch hat. „Fertig“ wartet darauf nicht.
		void nachsehen();
		if (r.ok) void neu_laden();
		if (r.ok && was === 'erlauben') window.dispatchEvent(new Event(ERLAUBT));
	}
	function schliessen() {
		if (sendet) return;
		if (frage) weg.add(frage.nr);
		[offen, unklar] = [false, null];
	}
</script>

{#if frage}
	{@const name = NAMEN[frage.app]}
	<Klopfblatt
		bleibt
		{offen}
		von={frage.app}
		bei="styr"
		titel={fertig ? `${name} und Styr kennen sich` : `${name} möchte sich verbinden`}
		satz={fertig ? TEXTE[frage.app].danach : `Steht diese Zahl auch in ${name}?`}
		zahl={fertig ? null : frage.zahl}
		klopft={!fertig}
		{fertig}
		onschliessen={schliessen}
		onweg={() => ([frage, fertig] = [null, false])}
	>
		{#if fertig}
			<button type="button" class="erlauben" onclick={schliessen}>Fertig</button>
		{:else}
			<ul>
				<li><span>{name} darf hier</span><span class="neben">{TEXTE[frage.app].hier}</span></li>
				<li><span>Styr darf dort</span><span class="neben">{TEXTE[frage.app].dort}</span></li>
			</ul>
			<p class="ort">{frage.ort}</p>
			<button type="button" class="erlauben" aria-disabled={sendet} onclick={() => void antworten('erlauben')}>{sendet ? 'Einen Augenblick …' : 'Erlauben'}</button>
			<button type="button" class="leise" aria-disabled={sendet} onclick={() => void antworten('ablehnen')}>Nicht erlauben</button>
		{/if}
	</Klopfblatt>
{/if}

<style>
	li {
		position: relative;
		display: grid;
		gap: 2px;
		padding: var(--raum-3) var(--raum-4);
	}

	li + li::before {
		content: '';
		position: absolute;
		top: 0;
		right: var(--raum-4);
		left: var(--raum-4);
		border-top: 0.5px solid var(--linie);
	}

	.neben {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		/* Kein einzelnes Wort in der letzten Zeile. */
		text-wrap: pretty;
	}

	.ort {
		margin: var(--raum-2) 0 0;
		font-size: var(--fussnote);
		color: var(--text-zweit);
		/* Kein Trennstrich: Er sähe aus, als gehörte er zur Adresse. */
		hyphens: none;
		overflow-wrap: anywhere;
	}
</style>
