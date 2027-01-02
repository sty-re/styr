<script lang="ts">
	/**
	 * „Verbraucht“: nach dem Kochen abbuchen (2026-12-14, Entwurf „B ·
	 * Wenn ihr Zeit habt“). Alles, was im Vorrat steht und dessen Einheit
	 * passt, ist angehakt. Ein Tipp auf die Zeile nimmt es heraus, ein Tipp
	 * auf die Menge ändert sie. Gebucht wird erst mit „Abbuchen“.
	 *
	 * Was Styr nicht umrechnen kann („2 Zehen“ gegen „1 Knolle“), steht
	 * darunter nur zur Frage, ob es leer ist.
	 *
	 * Bei geänderten Mengen fragt „Abbrechen“ nach. Die Kachel
	 * unter Heute bleibt stehen. Regeln und Buchung: lib/server/verbrauch.ts.
	 */
	import { menge_lesen } from '#lib/eingabe';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { einheit_fuer, zahl_zeigen } from '#lib/menge';
	import { ganz_markieren } from '#lib/nach_dem_tipp';
	import { am_netz, keine_verbindung, neu_laden, offline } from '#lib/netz';
	import { pfad } from '#lib/pfad';
	import { danach_text, type Verbrauch } from '#lib/verbrauch';
	import type { Abgebucht, Geoeffnet } from '#lib/server/verbrauch';
	import Formblatt from './Formblatt.svelte';
	import Symbol from './Symbol.svelte';

	let {
		rezeptId,
		portionen,
		onzu
	}: {
		rezeptId: string;
		/** Für so viele wurde gekocht. Gilt, solange der Server es nicht selbst weiß. */
		portionen: number;
		/** Das Blatt ist zu oder ging gar nicht erst auf. */
		onzu?: () => void;
	} = $props();

	type Zeile = Verbrauch['posten'][number] & { an: boolean; menge: number; text: string };

	let offen = $state(false);
	let sendet = $state(false);
	let id = $state('');
	let zeilen = $state<Zeile[]>([]);
	let unklar = $state<(Verbrauch['unklar'][number] & { leer: boolean })[]>([]);
	const etwas = $derived(zeilen.some((z) => z.an) || unklar.some((u) => u.leer));

	/** Fragt den Server; null, wenn es nicht ging (steht dann schon unten). */
	async function fragen<T>(rezept: string, koerper: object): Promise<T | null> {
		if (offline()) {
			keine_verbindung('der Vorrat');
			return null;
		}
		try {
			const antwort = await fetch(pfad(`/rezepte/${rezept}/verbrauch`), {
				method: 'POST',
				headers: { 'content-type': 'application/json' },
				body: JSON.stringify(koerper)
			});
			if (!antwort.ok) throw new Error(String(antwort.status));
			return (await antwort.json()) as T;
		} catch (fehler) {
			if (am_netz(fehler)) keine_verbindung('der Vorrat');
			else hinweis_zeigen({ text: 'Das hat nicht geklappt.' });
			return null;
		}
	}

	const schon = (name: string | null) =>
		hinweis_zeigen({ text: name ? `${name} hat den Vorrat schon angepasst.` : 'Der Vorrat ist schon angepasst.' });

	/** `kocht_seit_ms`: gleich vom Schlussbild aus, so lange war der Kochmodus offen. Ohne: über die Kachel unter Heute. */
	export async function oeffnen(kocht_seit_ms?: number) {
		const a = await fragen<Geoeffnet>(rezeptId, { art: 'oeffnen', neu: kocht_seit_ms !== undefined, portionen, kocht_seit_ms });
		if (a?.art === 'offen') {
			id = a.verbrauch.id;
			zeilen = a.verbrauch.posten.map((p) => ({ ...p, an: true, menge: p.rezept, text: zahl_zeigen(p.rezept) }));
			unklar = a.verbrauch.unklar.map((u) => ({ ...u, leer: false }));
			offen = true;
			return;
		}
		if (a?.art === 'schon') schon(a.name);
		if (a?.art === 'nichts') hinweis_zeigen({ text: 'Davon steht nichts im Vorrat.' });
		onzu?.();
	}

	function schliessen() {
		offen = false;
		onzu?.();
	}

	async function abbuchen(nichts = false) {
		if (sendet) return;
		sendet = true;
		// Für „Rückgängig“ merken: Bis dahin kann die Seite eine andere sein.
		const rezept = rezeptId;
		const welches = id;
		const a = await fragen<Abgebucht>(rezept, {
			art: 'abbuchen',
			id: welches,
			posten: nichts
				? []
				: zeilen.filter((z) => z.an).map(({ lebensmittelId, einheit, menge }) => ({ lebensmittelId, einheit, menge })),
			leer: nichts ? [] : unklar.filter((u) => u.leer).map((u) => u.lebensmittelId)
		});
		sendet = false;
		if (!a) return;
		if (a.art === 'schon') schon(a.name);
		else if (a.art === 'fehlt') hinweis_zeigen({ text: 'Das gibt es nicht mehr.' });
		else {
			hinweis_zeigen({
				text: a.sachen === 0 ? 'Nichts abgebucht' : a.sachen === 1 ? '1 Sache abgebucht' : `${a.sachen} Sachen abgebucht`,
				rueckgaengig: async () => {
					if (await fragen(rezept, { art: 'zurueck', id: welches })) await neu_laden();
				}
			});
		}
		schliessen();
		void neu_laden();
	}

	function getippt(z: Zeile) {
		const m = menge_lesen(z.text.trim());
		if (m !== null) z.menge = m;
		z.an = m !== null && m > 0;
	}

	/** Leer oder unlesbar: zurück auf das Rezept. Null heißt: nichts davon. */
	function verlassen(z: Zeile) {
		if (menge_lesen(z.text.trim()) === null || z.menge <= 0) {
			const nichts = z.text.trim() !== '' && z.menge <= 0;
			z.menge = z.rezept;
			z.an = !nichts;
		}
		z.text = zahl_zeigen(z.menge);
	}
</script>

<Formblatt fragt {offen} titel="Verbraucht" klein onschliessen={schliessen}>
	{#snippet links(weg)}
		<button type="button" class="kopfknopf" onclick={weg}>Abbrechen</button>
	{/snippet}
	{#snippet rechts()}
		<button type="button" class="kopfknopf fett" disabled={!etwas || sendet} onclick={() => abbuchen()}>Abbuchen</button>
	{/snippet}

	{#if zeilen.length > 0}
		<ul class="blatt-karte">
			{#each zeilen as z (z.lebensmittelId + z.einheit)}
				<li class:aus={!z.an}>
					<button type="button" class="wahl" role="checkbox" aria-checked={z.an} onclick={() => (z.an = !z.an)}>
						<span class="kreis" aria-hidden="true">{#if z.an}<Symbol name="haken" groesse="0.8em" />{/if}</span>
						<span class="was">
							{z.name}
							<span class="danach">{danach_text(z, z.an ? z.menge : null)}</span>
						</span>
					</button>
					<label class="menge">
						<!-- Das Maß hält das Feld genau so breit wie die Zahl. -->
						<span class="feld">
							<span class="mass" aria-hidden="true">{z.text || '0'}</span>
							<input
								bind:value={z.text}
								inputmode="decimal"
								enterkeyhint="done"
								autocomplete="off"
								maxlength="7"
								aria-label="Menge {z.name} in {z.einheit}"
								onfocus={ganz_markieren}
								oninput={() => getippt(z)}
								onblur={() => verlassen(z)}
								onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
							/>
						</span>
						<span aria-hidden="true">{einheit_fuer(z.menge, z.einheit)}</span>
					</label>
				</li>
			{/each}
		</ul>
	{/if}

	{#if unklar.length > 0}
		<h3 id="sonst-leer">{zeilen.length > 0 ? 'Sonst etwas leer?' : 'Etwas leer?'}</h3>
		<div class="chips" role="group" aria-labelledby="sonst-leer">
			{#each unklar as u (u.lebensmittelId)}
				<button type="button" class="chip" aria-pressed={u.leer} onclick={() => (u.leer = !u.leer)}>{u.name}</button>
			{/each}
		</div>
	{/if}

	<button type="button" class="nichts" disabled={sendet} onclick={() => abbuchen(true)}>Nichts abbuchen</button>
</Formblatt>

<style>
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	li {
		/* Die Linie beginnt beim Namen, nicht unter dem Kreis. */
		--trenner-links: calc(var(--raum-4) + 24px + var(--raum-3));
		display: flex;
		align-items: center;
		gap: var(--raum-2);
		padding-right: var(--raum-3);
	}

	.wahl {
		flex: 1;
		min-width: 0;
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		min-height: var(--zeile);
		padding: 9px 0 9px var(--raum-4);
		border: none;
		background: none;
		color: var(--text);
		font: inherit;
		font-size: var(--koerper);
		text-align: left;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.kreis {
		flex: none;
		display: grid;
		place-items: center;
		width: 24px;
		height: 24px;
		border-radius: 50%;
		background: var(--akzent);
		color: var(--text-auf-akzent);
	}

	.aus .kreis {
		background: none;
		border: 1.5px solid var(--linie-stark);
	}

	.was {
		min-width: 0;
		overflow-wrap: anywhere;
	}

	.danach {
		display: block;
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	/* Herausgenommen: zurückgenommen, aber noch lesbar. */
	.aus .was,
	.aus .menge {
		opacity: 0.55;
	}

	.menge {
		flex: none;
		display: flex;
		align-items: center;
		gap: 0.25em;
		min-height: var(--treffflaeche);
		padding: 0 10px;
		font-family: var(--schrift-menge);
		font-size: var(--koerper);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		cursor: text;
		position: relative;
		isolation: isolate;
	}

	/* Die Kapsel ist kleiner als die Trefffläche. */
	.menge::before {
		content: '';
		position: absolute;
		inset: 5px 0;
		z-index: -1;
		border-radius: var(--radius-rund);
		background: var(--linse);
	}

	.menge:focus-within::before {
		outline: 2px solid var(--akzent);
	}

	.feld {
		position: relative;
		display: inline-block;
		min-width: 1ch;
	}

	.mass {
		visibility: hidden;
		white-space: pre;
	}

	.feld input {
		position: absolute;
		inset: 0;
		width: 100%;
		padding: 0;
		border: none;
		outline: none;
		background: none;
		color: inherit;
		font: inherit;
		text-align: right;
	}

	h3 {
		margin: 0;
		padding: var(--raum-5) var(--raum-4) var(--raum-2);
		font-size: var(--kopfzeile);
		font-weight: 600;
		line-height: 1.3;
		color: var(--text-zweit);
	}

	.chips {
		display: flex;
		flex-wrap: wrap;
		gap: var(--raum-2);
	}

	.chip {
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-4);
		border: 0.5px solid var(--linie);
		border-radius: var(--radius-rund);
		background: var(--flaeche);
		color: var(--text);
		font: inherit;
		font-size: var(--unterzeile);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.chip[aria-pressed='true'] {
		border-color: transparent;
		background: var(--akzent);
		color: var(--text-auf-akzent);
		font-weight: 600;
	}

	.nichts {
		display: block;
		min-height: var(--treffflaeche);
		margin: var(--raum-3) auto 0;
		padding: 0 var(--raum-4);
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-size: var(--koerper);
		cursor: pointer;
	}

	.wahl:focus-visible,
	.chip:focus-visible,
	.nichts:focus-visible {
		outline: 2px solid var(--akzent);
		outline-offset: -2px;
	}
</style>
