<script lang="ts">
	/**
	 * „Und jetzt?“: eine Zutat tippen oder sagen, was getan wird. Ein Feld
	 * oben, darunter die Verben; sobald jemand tippt, stehen dort Namen.
	 */
	import { eingabe_zerlegen, einheit_lesen, treffer_finden, type Bekanntes } from '#lib/eingabe';
	import type { Handlung } from '#lib/aufnahme';
	import { pfad } from '#lib/pfad';
	import Blatt from '../Blatt.svelte';

	let {
		offen,
		rezeptId,
		verben,
		vorschlaege,
		bekannte,
		naechster,
		topf,
		ontun,
		onschliessen
	}: {
		offen: boolean;
		rezeptId: string;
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
		const q = new URLSearchParams(suche ? { q: suche } : g ? { g: String(g) } : {});
		gefunden = [];
		if (!offen || !wert.trim() || [...q].length === 0) return;
		const ab = new AbortController();
		const warten = setTimeout(async () => {
			try {
				const a = await fetch(pfad(`/rezepte/${rezeptId}/aufnehmen/namen?${q}`), { signal: ab.signal });
				if (a.ok) gefunden = ((await a.json()) as { namen: string[] }).namen.slice(0, 6);
			} catch {
				/* ohne Netz reicht, was da ist */
			}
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

<Blatt {offen} titel="Und jetzt?" klein {onschliessen}>
	{#snippet links()}<button type="button" class="auf-kopfknopf" onclick={onschliessen}>Abbrechen</button>{/snippet}
	<form
		class="dazu"
		onsubmit={(e) => {
			e.preventDefault();
			zutat();
		}}
	>
		<input class="auf-gross" bind:value={wert} placeholder="500 g Mehl" aria-label="Zutat mit Menge" autocomplete="off" autocapitalize="off" enterkeyhint="done" />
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
</Blatt>

<style>
	.dazu {
		display: flex;
		flex-direction: column;
		gap: var(--raum-3);
		padding: var(--raum-2) 0 var(--raum-3);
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
