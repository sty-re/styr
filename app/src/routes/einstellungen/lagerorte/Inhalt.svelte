<script lang="ts">
	import { tick } from 'svelte';
	import { enhance, type SubmitFunction } from '$app/forms';
	import { einstellungs_aktion } from '#lib/einstellungen';
	import { pfad } from '#lib/pfad';
	import { ORTE_MAX, SONSTIGES, type Ort } from '#lib/orte';
	import { stelle_halten } from '#lib/stelle';
	import Aktionsblatt from '#lib/components/Aktionsblatt.svelte';
	import Eingabedialog from '#lib/components/Eingabedialog.svelte';
	import Symbol from '#lib/components/Symbol.svelte';

	/**
	 * Lagerorte (2026-12-18). Liste mit Anzahl; Tippen öffnet Umbenennen
	 * und Vorauswahl. „Bearbeiten“ zeigt wie in den iOS-Einstellungen das
	 * rote Minus und einen Griff zum Ziehen (Pfeiltasten am Griff gehen
	 * auch). Liegt in einem Ort noch etwas, fragt Styr, wohin damit.
	 * „Sonstiges“ bleibt immer und steht zuletzt.
	 */
	type Daten = { orte: Ort[]; anzahl: Record<string, number> };
	type Antwort = { fehler?: string; ziel_fuer?: string; belegt?: number } | null;
	let { data, form }: { data: Daten; form: Antwort | Record<string, unknown> | null } = $props();
	const antwort = $derived(form as Antwort);

	/* Als Seite (+page.svelte) und im Einstellungsblatt. */
	const aktion = einstellungs_aktion();

	let bearbeiten = $state(false);
	const vom_server = $derived(data.orte.filter((o) => o.schluessel !== SONSTIGES));
	/**
	 * So soll die Reihe sein, vom Ziehen an, bis der Server sie hat. Kommen
	 * inzwischen frische Daten, etwa vom Zug davor, bleibt sie trotzdem so stehen.
	 */
	let wunsch = $state<string[] | null>(null);
	/** Die Orte außer „Sonstiges“, wie sie gerade zu sehen sind. */
	const reihe = $derived.by(() => {
		if (!wunsch) return vom_server;
		const stelle = (o: Ort) => (wunsch!.indexOf(o.schluessel) + 1 || Infinity);
		return [...vom_server].sort((a, b) => stelle(a) - stelle(b) || 0);
	});
	/** Wie viele Umstellungen noch unterwegs sind. Danach gilt wieder, was der Server sagt, auch wenn er abgelehnt hat. */
	let unterwegs = 0;
	const ordnen_aktion: SubmitFunction = async (hinaus) => {
		const danach = await aktion(hinaus);
		unterwegs++;
		return async (eingang) => {
			try {
				await danach?.(eingang);
			} finally {
				if (--unterwegs === 0 && !zieh) wunsch = null;
			}
		};
	};
	const sonstiges = $derived(data.orte.find((o) => o.schluessel === SONSTIGES));

	let gewaehlt = $state<Ort | null>(null);
	/** Ein Eingabedialog für beides: Zwei hätten dieselbe Titel-Id. */
	let dialog = $state<{ art: 'neu' } | { art: 'umbenennen'; ort: Ort } | null>(null);
	let ziel_fuer = $state<Ort | null>(null);

	let f_anlegen: HTMLFormElement | undefined = $state();
	let f_umbenennen: HTMLFormElement | undefined = $state();
	let f_ordnen: HTMLFormElement | undefined = $state();
	let f_vorauswahl: HTMLFormElement | undefined = $state();
	let f_entfernen: HTMLFormElement | undefined = $state();
	let w_schluessel = $state('');
	let w_name = $state('');
	let w_ziel = $state('');

	const anzahl = (o: Ort) => data.anzahl[o.schluessel] ?? 0;
	const sachen = (n: number) => (n === 1 ? '1 Sache' : `${n} Sachen`);

	async function senden(f: HTMLFormElement | undefined) {
		await tick();
		f?.requestSubmit();
	}

	function sichern(name: string) {
		const d = dialog;
		dialog = null;
		w_name = name;
		if (d?.art === 'umbenennen') {
			w_schluessel = d.ort.schluessel;
			void senden(f_umbenennen);
		} else void senden(f_anlegen);
	}

	function umbenennen() {
		if (gewaehlt) dialog = { art: 'umbenennen', ort: gewaehlt };
		gewaehlt = null;
	}

	function vorauswahl() {
		if (!gewaehlt) return;
		w_schluessel = gewaehlt.schluessel;
		gewaehlt = null;
		void senden(f_vorauswahl);
	}

	function entfernen(o: Ort, ziel = '') {
		if (!ziel && anzahl(o) > 0) {
			ziel_fuer = o;
			return;
		}
		ziel_fuer = null;
		w_schluessel = o.schluessel;
		w_ziel = ziel;
		void senden(f_entfernen);
	}

	// Zeigt doch etwas auf den Ort (Codes, Station), fragt der Server nach dem Ziel.
	$effect(() => {
		const s = antwort?.ziel_fuer;
		if (s) ziel_fuer = data.orte.find((o) => o.schluessel === s) ?? null;
	});

	function ordnen() {
		const neu = reihe.map((o) => o.schluessel).join(',');
		if (neu === vom_server.map((o) => o.schluessel).join(',') && unterwegs === 0) return void (wunsch = null);
		w_name = neu;
		void senden(f_ordnen);
	}

	/* --- Ziehen am Griff ------------------------------------------- */
	let zieh = $state<{ i: number; y: number; h: number; finger: number; vorher: string[] | null } | null>(null);
	let versatz = $state(0);

	function verschieben(von: number, nach: number) {
		const r = reihe.map((o) => o.schluessel);
		const [o] = r.splice(von, 1);
		r.splice(nach, 0, o);
		wunsch = r;
	}

	function griff_runter(e: PointerEvent, i: number) {
		e.preventDefault();
		if (zieh) return;
		const griff = e.currentTarget as HTMLElement;
		griff.setPointerCapture(e.pointerId);
		const zeile = griff.closest('.zeile') as HTMLElement | null;
		zieh = { i, y: e.clientY, h: zeile?.offsetHeight || 44, finger: e.pointerId, vorher: wunsch };
		versatz = 0;
	}

	function griff_bewegt(e: PointerEvent) {
		if (e.pointerId !== zieh?.finger) return;
		versatz = e.clientY - zieh.y;
		const nach = Math.max(0, Math.min(reihe.length - 1, zieh.i + Math.round(versatz / zieh.h)));
		if (nach !== zieh.i) {
			verschieben(zieh.i, nach);
			zieh = { ...zieh, y: zieh.y + (nach - zieh.i) * zieh.h, i: nach };
			versatz = e.clientY - zieh.y;
		}
	}

	function griff_los(e: PointerEvent) {
		if (e.pointerId !== zieh?.finger) return;
		zieh = null;
		versatz = 0;
		ordnen();
	}

	/** Das System hat den Finger übernommen: kein Loslassen, alles bleibt, wie es war. */
	function griff_abbruch(e: PointerEvent) {
		if (e.pointerId !== zieh?.finger) return;
		wunsch = unterwegs ? zieh.vorher : null;
		zieh = null;
		versatz = 0;
	}

	function griff_taste(e: KeyboardEvent, i: number) {
		const nach = e.key === 'ArrowUp' ? i - 1 : e.key === 'ArrowDown' ? i + 1 : -1;
		if (nach < 0 || nach >= reihe.length) return;
		e.preventDefault();
		verschieben(i, nach);
		ordnen();
		void tick().then(() => document.querySelectorAll<HTMLElement>('.griff')[nach]?.focus());
	}
</script>

<section>
	<div class="kopf">
		<h2>Orte</h2>
		<button type="button" class="textknopf treffziel akzent" onclick={() => (bearbeiten = !bearbeiten)}>
			{bearbeiten ? 'Fertig' : 'Bearbeiten'}
		</button>
	</div>
	<div class="karte">
		{#each reihe as o, i (o.schluessel)}
			<div
				class="zeile"
				class:gezogen={zieh?.i === i}
				style:transform={zieh?.i === i ? `translateY(${versatz}px)` : undefined}
			>
				{#if bearbeiten}
					<button
						type="button"
						class="minus treffziel"
						aria-label="„{o.name}“ entfernen"
						onclick={(e) => {
							// Gleich rückt der nächste Ort hierher. Ein zweiter Klick nähme den auch noch weg.
							stelle_halten(e.currentTarget, e.currentTarget.closest('dialog') ?? undefined);
							entfernen(o);
						}}
					>
						<Symbol name="minus-kreis" groesse="1.35em" />
					</button>
					<span class="name">{o.name}</span>
					<button
						type="button"
						class="griff"
						aria-label="„{o.name}“ verschieben, Pfeiltasten hoch und runter"
						onpointerdown={(e) => griff_runter(e, i)}
						onpointermove={griff_bewegt}
						onpointerup={griff_los}
						onpointercancel={griff_abbruch}
						onkeydown={(e) => griff_taste(e, i)}
					>
						<span></span><span></span><span></span>
					</button>
				{:else}
					<button type="button" class="knopfzeile kern" onclick={() => (gewaehlt = o)}>
						<span class="name">
							{o.name}
							{#if o.vorauswahl}<span class="marke">Vorauswahl</span>{/if}
						</span>
						<span class="wert">{anzahl(o) ? sachen(anzahl(o)) : 'leer'}</span>
					</button>
				{/if}
			</div>
		{/each}
		{#if sonstiges}
			<div class="zeile">
				{#if bearbeiten}
					<span class="platz"></span>
					<span class="name zweit">{sonstiges.name}</span>
				{:else}
					<button type="button" class="knopfzeile kern" onclick={() => (gewaehlt = sonstiges ?? null)}>
						<span class="name zweit">
							{sonstiges.name}
							{#if sonstiges.vorauswahl}<span class="marke">Vorauswahl</span>{/if}
						</span>
						<span class="wert">{anzahl(sonstiges) ? sachen(anzahl(sonstiges)) : 'leer'}</span>
					</button>
				{/if}
			</div>
		{/if}
		{#if data.orte.length < ORTE_MAX}
			<button type="button" class="zeile knopfzeile akzent" onclick={() => (dialog = { art: 'neu' })}>Lagerort hinzufügen …</button>
		{/if}
	</div>
	{#if antwort?.fehler && !antwort.ziel_fuer}
		<p class="fussnote fehler" role="alert">{antwort.fehler}</p>
	{:else if bearbeiten}
		<p class="fussnote">Am Griff ziehen, um die Reihenfolge zu ändern. „{sonstiges?.name ?? 'Sonstiges'}“ bleibt immer und steht zuletzt.</p>
	{:else}
		<p class="fussnote">
			In dieser Reihenfolge stehen die Abschnitte im Vorrat. Tippen zum Umbenennen oder als Vorauswahl beim Eintragen.
			Höchstens {ORTE_MAX} Orte.
		</p>
	{/if}
</section>

<form method="POST" action={pfad('/einstellungen/lagerorte?/anlegen')} use:enhance={aktion} bind:this={f_anlegen} hidden>
	<input type="hidden" name="name" value={w_name} />
</form>
<form method="POST" action={pfad('/einstellungen/lagerorte?/umbenennen')} use:enhance={aktion} bind:this={f_umbenennen} hidden>
	<input type="hidden" name="schluessel" value={w_schluessel} />
	<input type="hidden" name="name" value={w_name} />
</form>
<form method="POST" action={pfad('/einstellungen/lagerorte?/ordnen')} use:enhance={ordnen_aktion} bind:this={f_ordnen} hidden>
	<input type="hidden" name="reihe" value={w_name} />
</form>
<form method="POST" action={pfad('/einstellungen/lagerorte?/vorauswahl')} use:enhance={aktion} bind:this={f_vorauswahl} hidden>
	<input type="hidden" name="schluessel" value={w_schluessel} />
</form>
<form method="POST" action={pfad('/einstellungen/lagerorte?/entfernen')} use:enhance={aktion} bind:this={f_entfernen} hidden>
	<input type="hidden" name="schluessel" value={w_schluessel} />
	<input type="hidden" name="ziel" value={w_ziel} />
</form>

<Aktionsblatt
	offen={gewaehlt !== null}
	nachricht={gewaehlt ? `„${gewaehlt.name}“` : undefined}
	aktionen={[
		{ text: 'Umbenennen …', tun: umbenennen },
		...(gewaehlt && !gewaehlt.vorauswahl ? [{ text: 'Als Vorauswahl beim Eintragen', tun: vorauswahl }] : [])
	]}
	onabbrechen={() => (gewaehlt = null)}
/>

<Aktionsblatt
	offen={ziel_fuer !== null}
	nachricht={ziel_fuer
		? anzahl(ziel_fuer) > 0
			? `In „${ziel_fuer.name}“ ${anzahl(ziel_fuer) === 1 ? 'liegt 1 Sache' : `liegen ${anzahl(ziel_fuer)} Sachen`}. Wohin damit?`
			: `Auf „${ziel_fuer.name}“ zeigen noch Codes oder eine Station. Wohin damit?`
		: undefined}
	aktionen={data.orte
		.filter((o) => o.schluessel !== ziel_fuer?.schluessel)
		.map((o) => ({ text: `Nach ${o.name}`, tun: () => ziel_fuer && entfernen(ziel_fuer, o.schluessel) }))}
	onabbrechen={() => (ziel_fuer = null)}
/>

<Eingabedialog
	offen={dialog !== null}
	titel={dialog?.art === 'umbenennen' ? 'Umbenennen' : 'Lagerort hinzufügen'}
	text={dialog?.art === 'umbenennen'
		? 'Der neue Name gilt überall, auch für alles, was schon dort liegt.'
		: 'Wie heißt er? Am besten grob: ein Raum oder ein Gerät, kein einzelnes Regal.'}
	wert={dialog?.art === 'umbenennen' ? dialog.ort.name : ''}
	platzhalter={dialog?.art === 'umbenennen' ? dialog.ort.name : 'Keller'}
	aktion={dialog?.art === 'umbenennen' ? 'Sichern' : 'Hinzufügen'}
	onsichern={sichern}
	onschliessen={() => (dialog = null)}
/>

<style>
	section {
		margin-bottom: var(--raum-5);
	}
	.kopf {
		display: flex;
		align-items: baseline;
		justify-content: space-between;
		padding: 2px var(--raum-4) var(--raum-2);
	}
	h2 {
		font-size: var(--kopfzeile);
		font-weight: 600;
		line-height: 1.3;
		color: var(--text-zweit);
		margin: 0;
	}
	.karte {
		background: var(--flaeche);
		border-radius: var(--radius);
		overflow: hidden;
	}
	.zeile {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		min-height: var(--zeile);
		padding: 0 var(--raum-4);
		font-size: var(--koerper);
		color: var(--text);
		background: var(--flaeche);
		position: relative;
	}
	.gezogen {
		z-index: 1;
		box-shadow: 0 4px 16px rgb(0 0 0 / 0.18);
	}
	.knopfzeile {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-4);
		width: 100%;
		min-height: var(--zeile);
		background: none;
		border: none;
		padding: 0;
		font: inherit;
		color: inherit;
		text-align: left;
		cursor: pointer;
	}
	.zeile.knopfzeile {
		padding: 0 var(--raum-4);
	}
	.zeile.knopfzeile:active {
		background: var(--flaeche-gedrueckt);
	}
	/* Beim Bearbeiten steht vorn das Minus, die Linie beginnt trotzdem beim Namen. */
	.zeile:has(> :is(.minus, .platz)) {
		--trenner-links: calc(var(--raum-4) + var(--treffflaeche-eng) + var(--raum-3));
	}
	.name {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--raum-2);
	}
	.zweit,
	.wert {
		color: var(--text-zweit);
	}
	.wert {
		flex: 0 0 auto;
	}
	.marke {
		font-size: var(--fussnote);
		color: var(--akzent);
		border: 0.5px solid currentColor;
		border-radius: 999px;
		padding: 0 var(--raum-2);
	}
	.akzent {
		color: var(--akzent);
	}
	.minus {
		display: flex;
		background: none;
		border: none;
		padding: 0;
		color: var(--schwere-kritisch);
		cursor: pointer;
		min-width: var(--treffflaeche-eng);
		align-items: center;
	}
	/* Außerhalb der Rundung der ersten und letzten Zeile bleiben. */
	.minus::after {
		left: calc(50% + 2px);
	}
	.platz {
		min-width: var(--treffflaeche-eng);
	}
	.griff {
		display: flex;
		flex-direction: column;
		justify-content: center;
		gap: 3px;
		width: var(--treffflaeche);
		min-height: var(--treffflaeche);
		margin-right: calc(-1 * var(--raum-3));
		background: none;
		border: none;
		padding: 0 var(--raum-3);
		cursor: grab;
		touch-action: none;
	}
	.griff span {
		display: block;
		height: 2px;
		border-radius: 1px;
		background: var(--text-dritt, var(--text-zweit));
	}
	.textknopf {
		background: none;
		border: none;
		font: inherit;
		font-size: var(--unterzeile);
		cursor: pointer;
		padding: 0 var(--raum-1);
	}
	.fussnote {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: var(--raum-2) var(--raum-4) 0;
	}
	.fehler {
		color: var(--schwere-kritisch);
	}
</style>
