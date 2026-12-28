<script lang="ts">
	/**
	 * Das Rezept auf der Uhr, von der Essenszeit zurück gerechnet
	 * (lib/zeitplan.ts). Am Telefon untereinander, breiter mit Spuren für
	 * Hände, Herd und Ofen. Kräftig ist, wobei man selbst zu tun hat, blass,
	 * was von allein läuft. Geschätzte Zeiten haben einen gestrichelten Rand
	 * und ein „etwa“.
	 *
	 * In den Spuren stellt Ziehen ein, worauf ein Schritt wartet
	 * (`im_plan_einhaengen()`), und in eine andere Spur gezogen wechselt er
	 * den Platz. Dasselbe geht im Blatt, das eine gewählte Zeit öffnet.
	 */
	import { tick, type Snippet } from 'svelte';
	import { essenszeit_lesen, essenszeit_merken, ist_uhrzeit, sekunden_am_tag, uhrzeit } from '#lib/essenszeit';
	import { im_plan_einhaengen, schritt_aendern } from '#lib/rezept_bearbeiten';
	import type { Rezeptschritt } from '#lib/rezept_dokument';
	import type { RezeptEditor } from '#lib/rezept_editor.svelte';
	import { dauer_text } from '#lib/schritt_details';
	import { kurz_text, kurz_verb } from '#lib/verben';
	import { zeitplan_mit_rezepten, type Ablaufschritt } from '#lib/zeitplan';

	let {
		editor,
		gewaehlt,
		titel_von,
		ablaeufe,
		onwahl,
		onzeit,
		onansage,
		detail
	}: {
		editor: RezeptEditor;
		gewaehlt: string | null;
		titel_von: (id: string) => string;
		/** Die Schritte der eingesetzten Rezepte, je Rezept. */
		ablaeufe: Record<string, Ablaufschritt[]>;
		onwahl: (id: string) => void;
		/** Das Blatt mit Zeit, Platz und „Gleichzeitig“. */
		onzeit: (id: string) => void;
		onansage: (text: string) => void;
		/** Der gewählte Schritt, unter den Spuren. */
		detail?: Snippet;
	} = $props();

	let weite = $state(0);
	const breit = $derived(weite >= 620);

	let essen = $state('19:00');
	$effect(() => {
		essen = essenszeit_lesen();
	});
	const schritte = $derived(editor.dok.schritte);
	const planen = (alle: readonly Rezeptschritt[]) => zeitplan_mit_rezepten(alle, (id) => ablaeufe[id]);
	const plan = $derived(planen(schritte));
	/** Sekunden seit Mitternacht, wenn das Kochen beginnt. */
	const beginn = $derived(sekunden_am_tag(essen) - plan.gesamt_s);
	const um = (s: number) => uhrzeit(beginn + s);

	const text = (s: Rezeptschritt) => (s.unterrezept ? titel_von(s.unterrezept.id) : kurz_text(s.text) || 'Leer');
	const kurz = (s: Rezeptschritt) => (s.unterrezept ? titel_von(s.unterrezept.id) : kurz_verb(s.text) || 'Leer');
	const dauer = (z: { von_s: number; bis_s: number; geschaetzt: boolean }) => `${z.geschaetzt ? 'etwa ' : ''}${dauer_text(z.bis_s - z.von_s)}`;

	/** Untereinander in der Reihenfolge der Uhr. */
	const zeilen = $derived(schritte.map((s, i) => ({ s, z: plan.zeilen[i], nr: i + 1 })).sort((a, b) => a.z.von_s - b.z.von_s || a.nr - b.nr));

	/* --- Spuren -------------------------------------------------------- */
	type Block = (typeof zeilen)[number] & { reihe: number };
	const NAMEN: Record<string, string> = { haende: 'Hände', herd: 'Herd', ofen: 'Ofen', nebenbei: 'Nebenbei' };
	const spur_von = (s: Rezeptschritt) => (s.platz && s.platz !== 'haende' ? s.platz : s.laeuft_allein ? 'nebenbei' : 'haende');
	const spuren = $derived.by(() => {
		const je = new Map<string, Block[]>([
			['haende', []],
			['herd', []],
			['ofen', []]
		]);
		// Eine Spur, in der nichts liegt, sagt nichts.
		for (const x of zeilen) {
			const k = spur_von(x.s);
			const liste = je.get(k) ?? [];
			// Zwei Töpfe zugleich: untereinander.
			let reihe = 0;
			while (liste.some((b) => b.reihe === reihe && b.z.bis_s > x.z.von_s)) reihe++;
			liste.push({ ...x, reihe });
			je.set(k, liste);
		}
		return [...je].filter(([, bloecke]) => bloecke.length > 0).map(([k, bloecke]) => ({
			k,
			name: NAMEN[k] ?? k.charAt(0).toLocaleUpperCase('de') + k.slice(1),
			bloecke,
			reihen: Math.max(1, ...bloecke.map((b) => b.reihe + 1))
		}));
	});

	const NAME_PX = 104;
	const REIHE_PX = 62;
	const platz = $derived(Math.max(200, weite - NAME_PX));
	/**
	 * So viele Pixel je Minute, dass alles passt, aber mindestens so viele,
	 * dass auch auf den kürzesten Schritt seine Nummer passt. Dann rollt es.
	 */
	const px_min = $derived.by(() => {
		const kuerzester = Math.min(...plan.zeilen.map((z) => (z.bis_s - z.von_s) / 60));
		return Math.max(platz / Math.max(1, plan.gesamt_s / 60), Math.min(26 / kuerzester, 14));
	});
	/** Was auf einen Block passt, ungefähr gemessen. Ein halbes Wort hilft niemandem. */
	const passt = (t: string, w: number) => t.length * 8 + 16 <= w;
	const px = (s: number) => (s / 60) * px_min;
	const TAKTE = [5, 10, 15, 20, 30, 60, 120, 240, 720];
	const uhr = $derived.by(() => {
		const takt = (TAKTE.find((t) => t * px_min >= 76) ?? 1440) * 60;
		const marken: number[] = [];
		for (let t = Math.ceil(beginn / takt) * takt; t < beginn + plan.gesamt_s - takt * 0.45; t += takt) marken.push(t - beginn);
		return [...marken, plan.gesamt_s];
	});

	/* Der gewählte Schritt rollt ins Bild. */
	$effect(() => {
		void gewaehlt;
		void px_min;
		if (breit) void tick().then(() => bahnen?.querySelector('.block.an')?.scrollIntoView({ block: 'nearest', inline: 'nearest' }));
	});

	/** `wer`: die Nummer des Fingers, der zieht. */
	let zug = $state<{ id: string; wer: number; x: number; y: number; dx: number; dy: number; an: boolean } | null>(null);
	let bahnen: HTMLElement | undefined = $state();

	function runter(e: PointerEvent & { currentTarget: HTMLElement }, id: string) {
		if (e.button !== 0) return;
		// Zwei Finger wollen vergrößern, nicht umplanen.
		if (zug) return void (zug = null);
		e.currentTarget.setPointerCapture(e.pointerId);
		zug = { id, wer: e.pointerId, x: e.clientX, y: e.clientY, dx: 0, dy: 0, an: false };
	}
	function bewegt(e: PointerEvent) {
		if (e.pointerId !== zug?.wer) return;
		zug.dx = e.clientX - zug.x;
		zug.dy = e.clientY - zug.y;
		if (Math.hypot(zug.dx, zug.dy) > 5) zug.an = true;
	}
	let gezogen = false;
	function los(e: PointerEvent) {
		if (e.pointerId !== zug?.wer) return;
		const z = zug;
		zug = null;
		const lage = plan.zeilen.find((x) => x.id === z.id);
		const s = schritte.find((x) => x.id === z.id);
		// Mit der Maus kommt nach dem Loslassen noch ein Klick. Er gehört zum Ziehen.
		gezogen = z.an;
		setTimeout(() => (gezogen = false));
		// Nicht gezogen, oder jemand hat ihn inzwischen gelöscht.
		if (!z.an || !lage || !s) return;
		const ziel = [...(bahnen?.querySelectorAll<HTMLElement>('[data-spur]') ?? [])].find((el) => {
			const r = el.getBoundingClientRect();
			return e.clientY >= r.top && e.clientY < r.bottom;
		})?.dataset.spur;
		const vorher = editor.dok;
		editor.aendern((d) => {
			let neu = Math.abs(z.dx) > 8 ? im_plan_einhaengen(d, z.id, lage.von_s + (z.dx / px_min) * 60, plan.zeilen) : d;
			// Wo ein anderes Rezept läuft, sagen dessen Schritte.
			if (ziel && ziel !== spur_von(s) && !s.unterrezept)
				neu = schritt_aendern(neu, z.id, ziel === 'haende' ? { platz: null, laeuft_allein: false } : ziel === 'nebenbei' ? { platz: null, laeuft_allein: true } : { platz: ziel });
			return neu;
		});
		if (editor.dok !== vorher) onansage(`${text(s)} beginnt jetzt um ${um(planen(editor.dok.schritte).zeilen.find((x) => x.id === z.id)!.von_s)}`);
	}
</script>

<div class="zeitplan" bind:clientWidth={weite}>
	<div class="kopf">
		<h1>{editor.dok.titel || 'Ohne Namen'}</h1>
		<label class="essen">
			<span>Essen um</span>
			<input
				type="time"
				required
				value={essen}
				onchange={(e) => {
					if (!ist_uhrzeit(e.currentTarget.value)) return;
					essen = e.currentTarget.value;
					essenszeit_merken(essen);
				}}
			/>
		</label>
	</div>

	{#if weite === 0 || schritte.length === 0}
		<!-- noch nicht gemessen, oder nichts zu planen -->
	{:else if !breit}
		<ol class="liste">
			{#each zeilen as { s, z } (s.id)}
				<li>
					<button type="button" onclick={() => onzeit(s.id)}>
						<span class="wann">{um(z.von_s)}</span>
						<span class="balken" class:allein={s.laeuft_allein} class:etwa={z.geschaetzt}></span>
						<span class="was">{text(s)}<span class="dauer">{dauer(z)}</span></span>
					</button>
				</li>
			{/each}
		</ol>
	{:else}
		<div class="bahnen" bind:this={bahnen} style:--name="{NAME_PX}px">
			<div class="rollt" style:width="{NAME_PX + px(plan.gesamt_s)}px">
				<div class="uhr" aria-hidden="true">
					{#each uhr as t, i (t)}<span style:left="{px(t)}px" class:ende={i === uhr.length - 1} class:anfang={px(t) < 24}>{um(t)}</span>{/each}
				</div>
				{#each spuren as spur (spur.k)}
					<div class="spur" data-spur={spur.k} style:height="{spur.reihen * REIHE_PX + 12}px" role="group" aria-label={spur.name}>
						<span class="name">{spur.name}</span>
						<div class="bahn">
							{#each spur.bloecke as b (b.s.id)}
								{@const w = px(b.z.bis_s - b.z.von_s)}
								{@const wort = passt(kurz(b.s), w) && w >= 56 ? (w >= 170 ? text(b.s) : kurz(b.s)) : null}
								{@const lang = dauer_text(b.z.bis_s - b.z.von_s)}
								{@const zieht = zug?.an && zug.id === b.s.id}
								<button
									type="button"
									class="block"
									class:allein={b.s.laeuft_allein}
									class:etwa={b.z.geschaetzt}
									class:an={gewaehlt === b.s.id}
									class:zieht
									aria-pressed={gewaehlt === b.s.id}
									aria-label="{wort ? `${wort} ${lang}, ` : ''}Schritt {b.nr}: {text(b.s)}, {um(b.z.von_s)}, {dauer(b.z)}"
									title="{text(b.s)}, {um(b.z.von_s)}, {dauer(b.z)}"
									style:left="{px(b.z.von_s)}px"
									style:width="{Math.max(10, w - 3)}px"
									style:top="{b.reihe * REIHE_PX}px"
									style:transform={zieht ? `translate(${zug!.dx}px, ${zug!.dy}px)` : undefined}
									onpointerdown={(e) => runter(e, b.s.id)}
									onpointermove={bewegt}
									onpointerup={los}
									onpointercancel={(e) => e.pointerId === zug?.wer && (zug = null)}
									onclick={() => gezogen || onwahl(b.s.id)}
								>
									{#if wort}<span class="titel">{wort}</span>{' '}<span class="dauer">{lang}</span>
									{:else if w >= 20}<span class="titel nr">{b.nr}</span>{/if}
								</button>
							{/each}
						</div>
					</div>
				{/each}
			</div>
		</div>
		{#if detail && gewaehlt}<div class="detail">{@render detail()}</div>{/if}
	{/if}
</div>

<style>
	.zeitplan {
		width: 100%;
	}

	.kopf {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		justify-content: space-between;
		gap: 0 var(--raum-5);
		margin-bottom: var(--raum-4);
	}

	h1 {
		font-size: clamp(1.9rem, 1.6rem + 1.4vw, 2.4rem);
		line-height: 1.18;
		letter-spacing: -0.02em;
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	.essen {
		flex: 1 1 auto;
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		gap: var(--raum-4);
		font-size: 1.12rem;
	}

	.essen input {
		min-height: 48px;
		padding: 0;
		border: none;
		background: none;
		color: var(--akzent);
		font-family: var(--schrift-menge);
		font-size: 1.9rem;
		font-weight: 700;
		font-variant-numeric: tabular-nums;
		text-align: right;
		cursor: pointer;
	}

	.essen input::-webkit-calendar-picker-indicator {
		display: none;
	}

	/* --- Untereinander --- */
	.liste {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.liste button {
		display: grid;
		grid-template-columns: 3.4rem 7px 1fr;
		gap: var(--raum-4);
		width: 100%;
		min-height: 74px;
		padding: 0;
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		text-align: left;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.liste button:active {
		opacity: 0.6;
	}

	.wann {
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
		line-height: 1.3;
		font-size: 1.12rem;
	}

	.balken {
		margin-bottom: 6px;
		border-radius: 4px;
		background: var(--akzent);
	}

	.balken.allein {
		background: color-mix(in srgb, var(--akzent) 38%, var(--grund));
	}

	.balken.etwa {
		border: 1.5px dashed var(--akzent);
		background: none;
	}

	.was {
		padding-bottom: var(--raum-4);
		font-size: 1.2rem;
		font-weight: 600;
		line-height: 1.3;
		overflow-wrap: anywhere;
		min-width: 0;
	}

	.dauer {
		display: block;
		color: var(--text-zweit);
		font-size: var(--hinweis);
		font-weight: 400;
	}

	/* --- Spuren --- */
	.bahnen {
		overflow-x: auto;
		overscroll-behavior-x: contain;
		/* Der Ring um den gewählten Block soll nicht abgeschnitten werden. */
		padding: 0 4px 4px 0;
	}

	.uhr {
		position: relative;
		height: 34px;
		margin-left: var(--name);
		color: var(--text-zweit);
		font-size: var(--unterzeile);
		font-variant-numeric: tabular-nums;
	}

	.uhr span {
		position: absolute;
		transform: translateX(-50%);
	}

	.uhr .ende {
		transform: translateX(-100%);
	}

	.uhr .anfang {
		transform: none;
	}

	.spur {
		display: flex;
		border-top: 0.5px solid var(--linie-stark);
		padding: 7px 0 5px;
	}

	.spur:last-child {
		border-bottom: 0.5px solid var(--linie-stark);
	}

	.name {
		position: sticky;
		left: 0;
		z-index: 2;
		flex: none;
		width: calc(var(--name) - 5px);
		padding-right: var(--raum-2);
		background: var(--grund);
		font-size: var(--hinweis);
		font-weight: 600;
		line-height: 56px;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	/* 5 px Luft: Der Ring um einen Block ganz am Anfang verschwände sonst unter dem Namen. */
	.bahn {
		position: relative;
		flex: 1;
		margin-left: 5px;
	}

	.block {
		position: absolute;
		height: 56px;
		padding: 0 4px 0 7px;
		border: 1.5px solid transparent;
		border-radius: var(--radius-klein);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font: inherit;
		text-align: left;
		overflow: hidden;
		cursor: grab;
		touch-action: pan-y;
		user-select: none;
		-webkit-user-select: none;
		transition:
			left 0.25s ease-out,
			width 0.25s ease-out;
		-webkit-tap-highlight-color: transparent;
	}

	.block.allein {
		background: var(--akzent-leise);
		color: var(--text);
	}

	.block.etwa {
		border: 1.5px dashed var(--akzent);
		background: var(--grund);
		color: var(--text);
	}

	.block {
		/* Links steht der Name der Spur fest. */
		scroll-margin: 0 24px 0 calc(var(--name) + 24px);
	}

	.block.an {
		outline: 3px solid var(--akzent);
		outline-offset: 1px;
	}

	.block.zieht {
		z-index: 1;
		cursor: grabbing;
		opacity: 0.9;
		transition: none;
	}

	.block span {
		display: block;
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
		line-height: 1.3;
	}

	.block .titel {
		font-size: var(--unterzeile);
		font-weight: 600;
	}

	/* Zu schmal für Worte: die Nummer wie in der Schrittspalte. */
	.block .nr {
		margin: 0 -3px 0 -6px;
		text-align: center;
	}

	.block .dauer {
		font-size: var(--fussnote);
		color: inherit;
	}

	.detail {
		--foto-spalte: 16rem;
		--foto-hoch: 11.5rem;
		padding-top: var(--raum-5);
	}

	@container (min-width: 620px) {
		.essen {
			flex: none;
			margin-left: auto;
		}
	}
</style>
