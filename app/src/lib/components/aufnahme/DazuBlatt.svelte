<script lang="ts">
	/**
	 * „Und jetzt?“: eine Zutat tippen oder sagen, was getan wird. Ein Feld
	 * oben, darunter die Verben; sobald jemand tippt, stehen dort Namen.
	 */
	import type { Aufnahmewege } from '#lib/aufnahme_schlange';
	import { eingabe_zerlegen, einheit_lesen, treffer_finden, type Bekanntes } from '#lib/eingabe';
	import type { Handlung } from '#lib/aufnahme';
	import Formblatt from '../Formblatt.svelte';
	import Symbol from '../Symbol.svelte';

	let {
		offen,
		suchen,
		verben,
		vorschlaege,
		bekannte,
		naechster,
		topf,
		ontun,
		onsprechen,
		onschliessen
	}: {
		offen: boolean;
		/** Namen vom Server zu einem Wort (`q`) oder Gewicht (`g`). Ohne Netz keine. */
		suchen: Aufnahmewege['namen'];
		verben: string[];
		/** Zutaten, die jetzt passen könnten. */
		vorschlaege: string[];
		/** Zum Suchen ohne Netz. */
		bekannte: readonly Bekanntes[];
		/** Nachkochen: der Schritt, der als Nächstes kommt. */
		naechster: { id: string; text: string } | null;
		/** Was allein köchelt: Dorthin kann eine Zutat auch noch. */
		topf: { id: string; verb: string } | null;
		ontun: (h: Handlung) => void;
		/** Sagen statt tippen. Fehlt, wo Sprechen nicht eingerichtet ist. */
		onsprechen?: () => void;
		onschliessen: () => void;
	} = $props();

	const VERBEN_ZUERST = 9;
	let wert = $state('');
	let alle = $state(false);
	let in_topf = $state(false);
	let gefunden = $state<string[]>([]);
	$effect(() => {
		if (!offen) return;
		wert = '';
		alle = false;
		in_topf = false;
		gefunden = [];
	});

	const zerlegt = $derived(eingabe_zerlegen(wert));
	/** „500 g“ allein liest `eingabe_zerlegen` als Namen: Dann fehlt nur noch, was es ist. */
	const nur_menge = $derived.by(() => {
		const m = wert.trim().match(/^[\d.,/½¼¾⅓⅔⅛]+\s*(\p{L}*)$/u);
		return m && (!m[1] || einheit_lesen(m[1])) ? eingabe_zerlegen(`${wert.trim()} x`) : null;
	});
	const suche = $derived(nur_menge ? '' : zerlegt.name);
	const namen = $derived(
		!wert.trim() ? [] : gefunden.length > 0 ? gefunden : suche ? treffer_finden(suche, bekannte, 6).map((t) => t.name) : vorschlaege.slice(0, 6)
	);

	/* Mit Netz weiß der Server mehr: Er sucht überall und rät nach der Menge. */
	$effect(() => {
		const menge = nur_menge ?? zerlegt;
		const g = menge.menge !== null && menge.einheit === 'g' ? menge.menge : menge.einheit === 'kg' ? menge.menge! * 1000 : null;
		const frage: Record<string, string> | null = suche ? { q: suche } : g ? { g: String(g) } : null;
		gefunden = [];
		if (!offen || !wert.trim() || !frage) return;
		const ab = new AbortController();
		const warten = setTimeout(async () => {
			const namen = await suchen(frage, ab.signal);
			if (!ab.signal.aborted) gefunden = namen.slice(0, 6);
		}, 150);
		return () => {
			clearTimeout(warten);
			ab.abort();
		};
	});

	const wohin = $derived(in_topf && topf ? { schritt: topf.id } : {});
	function zutat(name?: string) {
		const m = nur_menge ?? zerlegt;
		const n = name ?? (nur_menge ? undefined : zerlegt.name);
		if (!n && m.menge === null) return;
		ontun({ art: 'zutat_dazu', name: n, menge: m.menge, einheit: m.einheit, ...wohin });
	}
	/** „marinieren“ steht nicht in der Liste, ist aber auch ein Verb. */
	const eigenes_verb = $derived(/^\p{L}{3,}(?:en|ern|eln)(?: lassen)?$/u.test(wert.trim()) && !nur_menge ? wert.trim() : null);
</script>

<Formblatt tippen fragt {offen} titel="Und jetzt?" klein {onschliessen}>
	{#snippet links(weg)}<button type="button" class="auf-kopfknopf" onclick={weg}>Abbrechen</button>{/snippet}
	<form
		class="dazu"
		onsubmit={(e) => {
			e.preventDefault();
			zutat();
		}}
	>
		<div class="eingabe">
			<input class="auf-gross" bind:value={wert} placeholder="500 g Mehl" aria-label="Zutat mit Menge" autocomplete="off" autocapitalize="off" enterkeyhint="done" />
			{#if onsprechen && !wert.trim()}
				<button type="button" class="sprechen" aria-label="Sprechen" title="Sprechen" onclick={onsprechen}><Symbol name="mikrofon" groesse="1.6rem" /></button>
			{/if}
		</div>
		{#if wert.trim()}
			<div class="auf-worte">
				{#each namen as n (n)}<button type="button" class="auf-text" onclick={() => zutat(n)}>{n}</button>{/each}
			</div>
			{#if topf}
				<label class="topf"><input type="checkbox" bind:checked={in_topf} /> Zu „{topf.verb}“</label>
			{/if}
			<div class="fuss">
				{#if eigenes_verb}<button type="button" class="auf-text" onclick={() => ontun({ art: 'verb', verb: eigenes_verb })}>Als Schritt</button>{/if}
				<button type="submit" class="auf-voll">Zutat dazu</button>
			</div>
		{:else}
			{#if naechster}
				<button type="button" class="auf-voll weiter" onclick={() => ontun({ art: 'schritt_beginnen', schritt: naechster.id })}>{naechster.text}</button>
			{/if}
			<div class="auf-worte verben">
				{#each alle ? verben : verben.slice(0, VERBEN_ZUERST) as v (v)}<button type="button" class="auf-text" onclick={() => ontun({ art: 'verb', verb: v })}>{v}</button>{/each}
			</div>
			{#if !alle && verben.length > VERBEN_ZUERST}<button type="button" class="auf-text mehr" onclick={() => (alle = true)}>Mehr</button>{/if}
		{/if}
	</form>
</Formblatt>

<style>
	.dazu {
		display: flex;
		flex-direction: column;
		gap: var(--raum-3);
		padding: var(--raum-2) 0 var(--raum-3);
	}

	.eingabe {
		display: flex;
		align-items: center;
		gap: var(--raum-4);
	}

	.sprechen {
		flex: none;
		display: grid;
		place-items: center;
		width: 60px;
		height: 60px;
		padding: 0;
		border: none;
		border-radius: 50%;
		background: var(--ruhend);
		color: var(--akzent);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.sprechen:active {
		opacity: 0.7;
	}

	.weiter {
		min-height: 60px;
		padding-block: var(--raum-3);
		text-align: left;
	}

	.mehr {
		align-self: flex-start;
		color: var(--text-zweit);
	}

	.topf {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		min-height: 48px;
		font-size: 1.1rem;
	}

	.topf input {
		width: 24px;
		height: 24px;
	}

	.fuss {
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--raum-5);
	}
</style>
