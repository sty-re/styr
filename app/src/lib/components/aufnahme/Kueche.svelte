<script lang="ts">
	/**
	 * Die laufende Aufnahme: der Text, der entsteht, und eine große Zahl.
	 * Liegt etwas auf der Waage, ist es das Gewicht mit Namen darunter,
	 * sonst die Uhr des Schritts. Unten Kamera, „Schritt fertig“ und „+“.
	 */
	import { onMount } from 'svelte';
	import type { Aufnahmeleitung } from '#lib/aufnahme.svelte';
	import { naechster_schritt, satz_mit_mengen, schritt_name } from '#lib/aufnahme';
	import { bild_verkleinern } from '#lib/bild';
	import type { Bekanntes } from '#lib/eingabe';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { pfad } from '#lib/pfad';
	import { uhr } from '#lib/uhr';
	import type { Aufnahmewege } from '#lib/aufnahme_schlange';
	import type { Waagenblick } from '#lib/waage.svelte';
	import Symbol from '../Symbol.svelte';
	import type { Lesewege } from '#lib/rezept_leitung';
	import DazuBlatt from './DazuBlatt.svelte';
	import { halten } from '#lib/halten';
	import type { Hinweise } from '#lib/ki_hinweise.svelte';
	import Sprechen from './Sprechen.svelte';

	let {
		leitung,
		titel,
		blick,
		waage,
		bekannte,
		suchen,
		wege,
		hinweise,
		sprache,
		lesen,
		onzutat,
		onschritt
	}: {
		leitung: Aufnahmeleitung;
		titel: string;
		blick: Waagenblick;
		waage: boolean;
		bekannte: readonly Bekanntes[];
		suchen: Aufnahmewege['namen'];
		wege: Lesewege;
		hinweise: Hinweise;
		/** Eingerichtet? Ohne Sprache gibt es kein Mikrofon (docs/ki.md). */
		sprache: boolean;
		lesen: boolean;
		onzutat: (id: string) => void;
		onschritt: (id: string) => void;
	} = $props();

	const d = $derived(leitung.dokument);
	const l = $derived(leitung.lage);
	const nachkochen = $derived(l.art === 'nachkochen');

	/* --- Uhren --------------------------------------------------------- */
	let jetzt = $state(Date.now());
	onMount(() => {
		const takt = setInterval(() => (jetzt = Date.now()), 250);
		return () => clearInterval(takt);
	});
	const gelaufen = (beginn: number) => uhr(Math.max(0, Math.floor((jetzt - beginn) / 1000)));
	const verb = (id: string) => schritt_name(d.schritte.find((s) => s.id === id));
	const laeuft = $derived(l.jetzt?.beginn != null ? { schritt: l.jetzt.schritt, beginn: l.jetzt.beginn } : null);
	/** Ohne etwas in den Händen ist die Uhr die von dem, was köchelt. */
	const vorn = $derived(laeuft ?? (l.jetzt ? null : (l.nebenbei.at(-1) ?? null)));
	/** Was „Schritt fertig“ meint, ist das, was dasteht: Sonst beendeten zwei, die zugleich drücken, zwei Schritte. */
	const dran = $derived(l.jetzt?.schritt ?? vorn?.schritt);
	const daneben = $derived(l.nebenbei.filter((x) => x.schritt !== vorn?.schritt));

	/* --- Gewicht ------------------------------------------------------- */
	const gewicht = $derived(waage && blick.sicht?.aufnahme?.rezeptId === leitung.rezeptId ? (blick.sicht.gewicht ?? null) : null);
	const liegt = $derived(gewicht && gewicht.g >= 2 && !gewicht.ueberlast ? gewicht : null);
	const namen = $derived((blick.sicht?.aufnahme?.vorschlaege ?? []).slice(0, 4));
	function wiegen(name?: string) {
		if (!liegt?.stabil) return;
		// Mit der Nummer der Null, zu der das Gewicht gehört: Hat es gerade jemand an der Waage bestätigt, zählt es nicht noch einmal.
		if (leitung.tun({ art: 'wiegen', g: liegt.g, name, tara_nr: blick.sicht?.aufnahme?.tara_nr })) gewogen();
	}
	const gewogen = () => void (blick.sicht && (blick.sicht = { ...blick.sicht, gewicht: null }));

	/* --- Sprechen ------------------------------------------------------ */
	let sprechen: Sprechen | undefined = $state();
	let spricht = $state(false);
	/** Der Finger liegt auf „+“. Der Knopf bleibt dann da (lib/halten.ts). */
	let haelt = $state(false);
	/** „+“ gedrückt halten spricht gleich, ohne das Blatt. Loslassen heißt dann „Fertig“. */
	const am_plus = halten({
		gilt: () => sprache,
		beginnen: () => {
			haelt = true;
			void sprechen?.beginnen();
		},
		loslassen: () => {
			haelt = false;
			sprechen?.loslassen();
		},
		abbrechen: () => {
			haelt = false;
			sprechen?.weggenommen();
		}
	});

	/* --- Kamera -------------------------------------------------------- */
	let kamera: HTMLInputElement | undefined = $state();
	let verarbeitet = $state(false);
	async function aufgenommen() {
		const datei = kamera?.files?.[0];
		if (!datei) return;
		verarbeitet = true;
		try {
			await leitung.foto(datei, (x) => bild_verkleinern(x as File));
		} catch {
			hinweis_zeigen({ text: 'Dieses Bild lässt sich nicht lesen.' });
		} finally {
			verarbeitet = false;
			if (kamera) kamera.value = '';
		}
	}

	/* --- Text ---------------------------------------------------------- */
	const laufende = $derived(new Set([l.jetzt?.schritt, ...l.nebenbei.map((x) => x.schritt)]));
	/** Das Neueste bleibt zu sehen: beim Nachkochen der laufende Schritt, sonst das Ende. */
	let text: HTMLElement | undefined = $state();
	const sichtbar = $derived(`${l.jetzt?.schritt}:${d.schritte.length}:${d.schritte.at(-1)?.zutaten.length}`);
	$effect(() => {
		void sichtbar;
		const ziel = text?.querySelector('[aria-current]');
		if (nachkochen) ziel?.scrollIntoView({ block: 'center' });
		else text?.scrollTo(0, text.scrollHeight);
	});

	let dazu = $state(false);
	const naechster = $derived.by(() => {
		const s = naechster_schritt(leitung.gezeigt);
		return s ? { id: s.id, text: s.text.replace(/\.$/, '') } : null;
	});
	const topf = $derived(l.jetzt || nachkochen ? null : l.nebenbei.length > 0 ? { id: l.nebenbei.at(-1)!.schritt, verb: verb(l.nebenbei.at(-1)!.schritt) } : null);
	/** Köchelt der laufende Schritt allein, gehört eine Zutat vielleicht trotzdem hinein. */
	const topf_jetzt = $derived(
		laeuft && !nachkochen && d.schritte.find((s) => s.id === laeuft.schritt)?.laeuft_allein ? { id: laeuft.schritt, verb: verb(laeuft.schritt) } : topf
	);
</script>

<!-- Ein <button> bricht nicht mit der Zeile um, deshalb hier Text mit der Rolle eines Knopfs. -->
{#snippet wort(text: string, zutat: string | null, schritt: string)}
	{@const tun = () => (zutat ? onzutat(zutat) : onschritt(schritt))}<span
		class={zutat ? 'zutat' : 'satz'}
		role="button"
		tabindex="0"
		onclick={tun}
		onkeydown={(e) => {
			if (e.key !== 'Enter' && e.key !== ' ') return;
			e.preventDefault();
			tun();
		}}>{text}</span
	>{/snippet}

<div class="kueche">
	<div class="text" bind:this={text}>
		<h1>{titel}</h1>
		{#each d.schritte as s (s.id)}
			{@const satz = satz_mit_mengen(s)}
			<div class="schritt" class:spaeter={nachkochen && s.dauer_gemessen_s === null && !laufende.has(s.id)} aria-current={s.id === l.jetzt?.schritt ? 'step' : undefined}>
				<p>
					{#each satz.teile as t, i (i)}{@render wort(t.text, t.zutat, s.id)}{/each}{#each satz.dazu as t, i (t.zutat)}{i > 0 ? ', ' : satz.teile.length > 0 ? ' ' : ''}{@render wort(t.text, t.zutat, s.id)}{/each}
				</p>
				{#if s.bildId}<button type="button" class="foto" aria-label="Schritt mit Foto" onclick={() => onschritt(s.id)}><img src={leitung.bild(s.bildId) ?? pfad(`/rezepte/${leitung.rezeptId}/schrittbild/${s.bildId}`)} alt="" /></button>{/if}
			</div>
		{/each}
	</div>

	<div class="jetzt">
		{#if liegt}
			<p class="zahl" class:bewegt={!liegt.stabil}>{Math.round(liegt.g).toLocaleString('de-DE')}<span class="einheit">g</span></p>
			<div class="namen">
				{#each namen as n (n)}<button type="button" class="auf-text" disabled={!liegt.stabil} onclick={() => wiegen(n)}>{n}</button>{/each}
				<button type="button" class="auf-text andere" disabled={!liegt.stabil} onclick={() => wiegen()}>Später</button>
			</div>
		{:else if vorn}
			<p class="zahl" role="timer" aria-label={verb(vorn.schritt)}>{gelaufen(vorn.beginn)}</p>
		{:else if naechster}
			<button type="button" class="auf-text weiter" onclick={() => leitung.tun({ art: 'schritt_beginnen', schritt: naechster.id })}>{naechster.text}</button>
		{:else if !nachkochen}
			<div class="auf-worte verben jetzt-was">
				{#each leitung.sicht.verben.slice(0, 6) as v (v)}<button type="button" class="auf-text" onclick={() => leitung.tun({ art: 'verb', verb: v })}>{v}</button>{/each}
			</div>
		{/if}
		{#each daneben as x (x.schritt)}
			<button type="button" class="auf-text daneben" onclick={() => leitung.tun({ art: 'schritt_fertig', schritt: x.schritt })} aria-label="{verb(x.schritt)} fertig">
				<span>{verb(x.schritt)}</span><span class="auf-wert">{gelaufen(x.beginn)}</span><Symbol name="haken" groesse="1.1em" />
			</button>
		{/each}
	</div>

	<div class="knoepfe" class:spricht>
		{#if sprache}
			<Sprechen bind:this={sprechen} bind:aktiv={spricht} {leitung} {wege} {hinweise} {lesen} bekannte={bekannte.map((b) => b.name)} liegt={liegt?.stabil ? { g: liegt.g, tara_nr: blick.sicht?.aufnahme?.tara_nr } : null} ongewogen={gewogen} />
		{/if}
		{#if !spricht}
		<button type="button" class="rund" aria-label="Schritt fertig" title="Schritt fertig" disabled={!dran} onclick={() => leitung.tun({ art: 'schritt_fertig', schritt: dran })}>
			<Symbol name="haken" groesse="1.7em" />
		</button>
		<button type="button" class="rund kamera" aria-label="Foto machen" title="Foto machen" disabled={verarbeitet} onclick={() => kamera?.click()}>
			<Symbol name="foto" groesse="2.3em" />
		</button>
		{/if}
		{#if !spricht || haelt}
		<button
			type="button"
			class="rund plus"
			class:unterm-finger={spricht}
			aria-label="Zutat oder Schritt dazu"
			title="Zutat oder Schritt dazu"
			use:am_plus
			onclick={() => (dazu = true)}
		>
			<Symbol name="plus" groesse="1.7em" />
		</button>
		{/if}
		<input bind:this={kamera} type="file" accept="image/*" capture="environment" hidden onchange={aufgenommen} />
	</div>
</div>

<DazuBlatt
	offen={dazu}
	{suchen}
	verben={leitung.sicht.verben}
	vorschlaege={leitung.sicht.vorschlaege}
	{bekannte}
	{naechster}
	topf={topf_jetzt}
	ontun={(h) => {
		if (leitung.tun(h)) dazu = false;
	}}
	onsprechen={sprache
		? () => {
				dazu = false;
				void sprechen?.beginnen();
			}
		: undefined}
	onschliessen={() => (dazu = false)}
/>

<style>
	.kueche {
		flex: 1;
		min-height: 0;
		display: flex;
		flex-direction: column;
	}

	.text {
		flex: 0 1 auto;
		min-height: 5rem;
		overflow-y: auto;
		overscroll-behavior: contain;
		-webkit-overflow-scrolling: touch;
		/* Was noch kommt, läuft unten aus, statt mitten im Buchstaben zu enden. */
		padding-bottom: var(--raum-5);
		mask-image: linear-gradient(to top, transparent, #000 var(--raum-5));
	}

	h1 {
		margin: var(--raum-2) 0 var(--raum-3);
		font-size: 2.1rem;
		font-weight: 700;
		line-height: 1.15;
		letter-spacing: -0.01em;
	}

	.schritt {
		display: flex;
		align-items: flex-start;
		gap: var(--raum-4);
		padding: var(--raum-2) 0 var(--raum-3);
		font-size: 1.35rem;
		line-height: 1.45;
	}

	.schritt p {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.spaeter,
	.spaeter .zutat {
		color: var(--text-zweit);
	}

	.satz,
	.zutat {
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.zutat {
		color: var(--akzent);
		font-weight: 600;
	}

	.foto {
		flex: none;
		padding: 0;
		border: none;
		background: none;
		cursor: pointer;
	}

	.foto img {
		display: block;
		width: 76px;
		height: 76px;
		border-radius: var(--radius-innen);
		object-fit: cover;
	}

	.jetzt {
		flex: 1 0 auto;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		padding: var(--raum-3) 0;
	}

	.zahl {
		color: var(--akzent);
		font-family: var(--schrift-menge);
		font-size: clamp(4.6rem, min(26vw, 17vh), 8.5rem);
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		line-height: 1.05;
		letter-spacing: -0.02em;
	}

	.zahl.bewegt {
		opacity: 0.55;
	}

	.einheit {
		margin-left: 0.12em;
		font-size: 0.38em;
		letter-spacing: 0;
	}

	.namen {
		display: flex;
		flex-wrap: wrap;
		justify-content: center;
		gap: 0 var(--raum-5);
	}

	.namen .andere {
		color: var(--text-zweit);
		font-weight: 400;
	}

	.jetzt-was {
		width: 100%;
		max-width: 26rem;
		gap: var(--raum-3);
	}

	.jetzt-was button {
		min-height: 60px;
		font-size: 1.35rem;
		text-align: center;
	}

	.weiter {
		font-size: 1.6rem;
		line-height: 1.3;
		text-align: center;
	}

	.daneben {
		display: inline-flex;
		align-items: center;
		gap: var(--raum-3);
		color: var(--text);
		font-weight: 400;
	}

	.daneben :global(svg) {
		color: var(--akzent);
	}

	.knoepfe {
		flex: none;
		display: flex;
		align-items: center;
		justify-content: center;
		gap: clamp(1.75rem, 12vw, 3.5rem);
		padding: var(--raum-3) 0 calc(var(--raum-5) + env(safe-area-inset-bottom));
	}

	/* So hoch wie mit den Knöpfen: Beim Sprechen springt nichts. */
	.knoepfe.spricht {
		display: block;
		padding-block: calc(var(--raum-3) + 24px) calc(var(--raum-5) + 24px + env(safe-area-inset-bottom));
	}

	/* Solange der Finger darauf liegt, bleibt der Knopf, nur nicht zu sehen. */
	.unterm-finger {
		position: absolute;
		opacity: 0;
	}

	.plus {
		touch-action: manipulation;
		user-select: none;
		-webkit-user-select: none;
		-webkit-touch-callout: none;
	}

	.rund {
		display: grid;
		place-items: center;
		width: 64px;
		height: 64px;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: var(--ruhend);
		color: var(--akzent);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.kamera {
		width: 104px;
		height: 104px;
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
	}

	.rund:active {
		opacity: 0.7;
	}

	.rund:disabled {
		color: var(--ruhend-inhalt);
		cursor: default;
	}

	.kamera:disabled {
		background: var(--ruhend);
	}

	@media (min-width: 768px) {
		.schritt {
			font-size: 1.5rem;
		}

		.foto img {
			width: 96px;
			height: 96px;
		}
	}

	/* Breit steht der Text links und die Zahl mit den Knöpfen rechts daneben. */
	@media (min-width: 900px) {
		.kueche {
			display: grid;
			grid-template: 1fr auto / minmax(0, 1.15fr) minmax(0, 1fr);
			gap: 0 var(--raum-7);
		}

		.text {
			grid-row: 1 / 3;
			max-width: 40rem;
			padding-bottom: var(--raum-6);
		}

		.zahl {
			font-size: clamp(6rem, 13vw, 11rem);
		}
	}

	@media (max-height: 520px) and (max-width: 899px) {
		.kamera {
			width: 76px;
			height: 76px;
		}
	}
</style>
