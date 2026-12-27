<script lang="ts">
	/**
	 * Ein Schritt, wie er später im Kochmodus steht: Foto, Satz, darunter
	 * Zutaten, Hitze und Zeit als Zeilen. Ein Tipp auf eine Zeile öffnet ihr
	 * Blatt.
	 *
	 * Ohne Satz fragt die Seite „Was passiert als Nächstes?“ und bietet die
	 * Verben an. Die Frage ist das Textfeld selbst. Einen Schritt gibt es
	 * erst, sobald etwas darin steht.
	 */
	import { untrack, type Snippet } from 'svelte';
	import { feld_beginnt } from '#lib/feld_verlauf';
	import { ist_fraglich } from '#lib/fraglich';
	import { menge_zeigen } from '#lib/menge';
	import { pfad } from '#lib/pfad';
	import { gleich } from '#lib/rezept_abgleich';
	import {
		schritt_aendern,
		schritt_einfuegen,
		schritt_entfernen,
		satz_teilen,
		stelle_von,
		verb_setzen
	} from '#lib/rezept_bearbeiten';
	import { HOECHSTENS, neuer_schritt, type Rezeptdokument, type Rezeptschritt } from '#lib/rezept_dokument';
	import type { RezeptEditor } from '#lib/rezept_editor.svelte';
	import { endet_in_zutat } from '#lib/satz_lesen';
	import { dauer_text } from '#lib/schritt_details';
	import { VERBEN, eigenes_verb, type Verb } from '#lib/verben';
	import Symbol from '../Symbol.svelte';
	import { anteil_text } from './AnteilBlatt.svelte';
	import Foto from './Foto.svelte';
	import Fotowahl from './Fotowahl.svelte';
	import Satzfeld from './Satzfeld.svelte';
	import Stimmt from './Stimmt.svelte';
	import type { Zutatwahl } from './ZutatBlatt.svelte';

	let {
		editor,
		rezeptId,
		id,
		stelle,
		verben,
		titel_von,
		wiegbar,
		oben,
		onzutat,
		onzeit,
		onhitze,
		onanteil,
		onrezept,
		onmenue,
		onweiter,
		onsprung,
		onverbinden,
		oneinfuegen
	}: {
		editor: RezeptEditor;
		rezeptId: string;
		id: string;
		/** Wohin der Schritt käme, wenn es ihn noch nicht gibt. */
		stelle: number;
		/** Verben, die dieser Haushalt sonst noch schreibt. */
		verben: readonly string[];
		titel_von: (id: string) => string;
		wiegbar: boolean;
		/** Über dem Satz, beim ersten Schritt eines neuen Rezepts der Name. */
		oben?: Snippet;
		onzutat: (wahl: Zutatwahl) => void;
		onzeit: (id: string) => void;
		onhitze: (id: string) => void;
		onanteil: (id: string) => void;
		/** „Anderes Rezept“ wählen. */
		onrezept: () => void;
		onmenue: (id: string, rechteck: DOMRect) => void;
		/** Enter am Ende des Satzes. */
		onweiter: () => void;
		/** Zu einem anderen Schritt, mit dem Cursor an dieser Stelle. */
		onsprung: (id: string, cursor: number) => void;
		/** An den Schritt davor hängen. false: Das geht hier nicht. */
		onverbinden: (id: string) => boolean;
		/** Mehr als ein Satz wurde eingefügt. */
		oneinfuegen: (text: string) => void;
	} = $props();

	const leer = $derived(neuer_schritt({ id }));
	const da = $derived(editor.dok.schritte.find((s) => s.id === id));
	const schritt = $derived(da ?? leer);
	const ohne_satz = $derived(!schritt.text && !schritt.unterrezept);
	const nr = $derived(da ? stelle_von(editor.dok, id) + 1 : stelle + 1);

	/** Ändert den Schritt und legt ihn dafür an, falls es ihn noch nicht gibt. */
	const mit = (d: Rezeptdokument, wie: (s: Rezeptschritt) => Rezeptschritt) =>
		stelle_von(d, id) >= 0 ? schritt_aendern(d, id, wie(d.schritte[stelle_von(d, id)])) : schritt_einfuegen(d, wie(leer), stelle);

	/* --- Satz ---------------------------------------------------------- */
	let feld: Satzfeld | undefined = $state();
	let wahl: Fotowahl | undefined = $state();
	/**
	 * Der Satz, bevor jemand darin getippt hat, null: Es hat niemand getippt.
	 * Nur wirklich Eingegebenes wird ausgewertet. Was schon dastand, ist
	 * gelesen, oder jemand hat es mit Absicht so gelassen.
	 */
	let vorher: string | null = null;

	export function fokus(cursor?: number) {
		feld?.fokus(cursor);
		vorher = null;
		feld_beginnt(document.activeElement);
	}
	export const cursor = () => feld?.cursor() ?? null;
	/** Rückgängig hat den Satz getauscht: Er ist nicht neu getippt. */
	export const getauscht = () => (vorher = null);
	export const foto_waehlen = (knopf: Element) => wahl?.oeffnen(knopf);
	export const foto_nehmen = (datei: Blob) => wahl?.nehmen(datei);

	/** Das Feld ist verlassen: Mengen, Zeit und Hitze im Satz werden Zeilen. */
	export function uebernehmen() {
		editor.gruppe_beenden();
		const alt = vorher;
		vorher = null;
		if (!da || alt === null) return;
		const davor = editor.dok;
		const gelesen = editor.saetze.lesen(davor, id, alt);
		// „Anbraten“ setzt nur den Platz am Herd. Als eigener Schritt täte der nächste Tipp auf „Rückgängig“ scheinbar nichts.
		const sichtbar = (d: Rezeptdokument) => ({ ...d.schritte.find((s) => s.id === id), platz: null, laeuft_allein: false });
		if (gleich(sichtbar(davor), sichtbar(gelesen))) editor.ergaenzen(gelesen);
		else editor.aendern(gelesen);
	}
	/** Der Klick kommt, bevor das Feld verlassen ist: Erst lesen, dann öffnen. Sonst zeigte das Blatt den Stand von vorher. */
	const erst_lesen = <E extends Event>(tun: (e: E) => void) => (e: E) => {
		uebernehmen();
		tun(e);
	};
	/** Hat das Lesen die angetippte Zeile gerade gestrichen, gibt es nichts zu öffnen. */
	const zutat_auf = (z: string) => editor.dok.schritte.some((s) => s.zutaten.some((x) => x.id === z)) && onzutat({ schritt: id, id: z });
	/**
	 * Die App geht in den Hintergrund, vielleicht für immer: Ausgewertet wird
	 * trotzdem noch, nur nicht mitten im Wort. Aus „500 g Zuck“ entstünde sonst
	 * ein Lebensmittel „Zuck“. Gesichert ist der Satz so oder so.
	 */
	export function zwischendurch() {
		const an = feld?.schreibt_an() ?? null;
		if (an !== null && (an < schritt.text.length || endet_in_zutat(schritt.text, vorher ?? ''))) return;
		uebernehmen();
	}
	function tippen(text: string) {
		vorher ??= schritt.text;
		editor.aendern((d) => mit(d, (s) => ({ ...s, text })), `text:${id}`);
	}

	function enter(cursor: number) {
		if (!schritt.text.trim()) return;
		const hinten = schritt.text.slice(cursor).trim();
		if (!hinten || /^[.!?]$/.test(hinten) || !schritt.text.slice(0, cursor).trim()) {
			uebernehmen();
			onweiter();
			return;
		}
		const t = satz_teilen(editor.dok, id, cursor, vorher);
		if (!t) {
			uebernehmen();
			onweiter();
			return;
		}
		editor.gruppe_beenden();
		vorher = null;
		editor.aendern(t.dokument);
		onsprung(t.id, 0);
	}

	/** Löschen am Anfang: ein leerer Schritt geht, sonst hängt er sich an den vorigen. */
	function anfang(): boolean {
		const davor = editor.dok.schritte[nr - 2];
		if (!davor || davor.unterrezept) return false;
		if (!schritt.text.trim() && schritt.zutaten.length === 0 && !schritt.bildId) {
			if (da) editor.aendern((d) => schritt_entfernen(d, id));
			onsprung(davor.id, davor.text.length);
			return true;
		}
		if (!da) return false;
		uebernehmen();
		return onverbinden(id);
	}

	/* --- Verben -------------------------------------------------------- */
	const VORN = 7;
	let alle = $state(false);
	$effect(() => {
		void id;
		alle = false;
		untrack(() => feld?.anderer_satz());
	});
	const angebot = $derived([...VERBEN, ...verben.map(eigenes_verb)]);
	const gezeigt = $derived(alle ? angebot : angebot.slice(0, VORN));
	function verb_nehmen(v: Verb) {
		editor.aendern((d) => mit(d, (s) => verb_setzen(s, v)));
		vorher = null;
	}

	/* --- Foto ---------------------------------------------------------- */
	/** Für genau diesen Schritt, auch wenn hier inzwischen ein anderer steht. */
	const foto = $derived.by(() => {
		const [ziel, wohin, neu] = [id, stelle, leer];
		return (daten: Blob) => {
			if (stelle_von(editor.dok, ziel) < 0) editor.aendern((d) => schritt_einfuegen(d, neu, wohin), 'foto');
			editor.foto_setzen(ziel, daten);
		};
	});

	/* Passt es bei großer Schrift nicht in eine Zeile, bricht es vor der Betriebsart um, nicht mitten in „Ober-/Unterhitze“ (U+2060 klebt). */
	const hitze_text = $derived(
		schritt.grad !== null ? [`${schritt.grad} °C`, schritt.hitze?.replace('-/', '-\u2060/')].filter(Boolean).join(' ') : (schritt.hitze?.replace(/^kleine Hitze$/, 'klein').replace(/^mittlere Hitze$/, 'mittel').replace(/^starke Hitze$/, 'stark') ?? null)
	);
</script>

{@render oben?.()}
<div class="schrittseite" class:mit-foto={!!schritt.bildId}>
	{#if schritt.bildId}
		<div class="fotospalte">
			<Foto
				adresse={pfad(`/rezepte/${rezeptId}/schrittbild/${schritt.bildId}`)}
				lokal={editor.foto(schritt.bildId)}
				beschreibung="Foto zu Schritt {nr}"
				onfoto={foto}
				onweg={() => editor.aendern((d) => schritt_aendern(d, id, { bildId: null }))}
				onnochmal={() => editor.foto_nochmal(schritt.bildId)}
			/>
		</div>
	{/if}
	<div>
		{#if schritt.abschnitt}<p class="abschnitt">{schritt.abschnitt}</p>{/if}
		{#if schritt.unterrezept}
			<p class="anderes">{titel_von(schritt.unterrezept.id)}</p>
			<button type="button" class="ed-zeile" onclick={erst_lesen(() => onanteil(id))}>
				<span>Anteil</span><span class="ed-wert">{anteil_text(schritt.unterrezept.faktor)}</span>
			</button>
		{:else}
			<div class="satz">
				<Satzfeld
					bind:this={feld}
					wert={schritt.text}
					beschriftung="Schritt {nr}"
					platzhalter="Was passiert als Nächstes?"
					hoechstens={HOECHSTENS.text}
					onbeginn={() => (vorher = null)}
					oninput={tippen}
					onverlassen={uebernehmen}
					onenter={enter}
					onanfang={anfang}
					{oneinfuegen}
				/>
				<Stimmt {editor} was={id} name="Schritt {nr}" satz />
			</div>
			{#if ohne_satz}
				<ul class="verben" aria-label="Was passiert">
					{#each gezeigt as v (v.name)}<li><button type="button" onclick={() => verb_nehmen(v)}>{v.name}</button></li>{/each}
					<li><button type="button" onclick={erst_lesen(onrezept)}>Anderes Rezept</button></li>
					{#if !alle}<li><button type="button" onclick={() => (alle = true)}>Weitere</button></li>{/if}
				</ul>
			{/if}
		{/if}
		{#if da && (!ohne_satz || schritt.zutaten.length > 0) && !schritt.unterrezept}
			<ul class="ed-zeilen" aria-label="Zu diesem Schritt">
				{#each schritt.zutaten as z (z.id)}
					<li class:ed-fraglich={ist_fraglich(editor.dok, z.id)}>
						<button type="button" class="ed-zeile" onclick={erst_lesen(() => zutat_auf(z.id))}>
							<span>{z.name}{#if z.ersatz}<span class="ed-klein">oder {z.ersatz}</span>{/if}</span>
							<span class="ed-wert">{z.einheit === 'Stück' ? menge_zeigen(z.menge, null) : menge_zeigen(z.menge, z.einheit)}</span>
						</button>
						<Stimmt {editor} was={z.id} name={z.name} />
					</li>
				{/each}
				{#if hitze_text}
					<li>
						<button type="button" class="ed-zeile" onclick={erst_lesen(() => onhitze(id))}><span>Hitze</span><span class="ed-wert">{hitze_text}</span></button>
					</li>
				{/if}
				{#if schritt.dauer_s !== null}
					<li>
						<button type="button" class="ed-zeile" onclick={erst_lesen(() => onzeit(id))}><span>Zeit</span><span class="ed-wert">{dauer_text(schritt.dauer_s)}</span></button>
					</li>
				{/if}
			</ul>
		{/if}
		{#if da && !ohne_satz}
			<div class="ed-aktionen">
				{#if !schritt.unterrezept}
					<button type="button" class="ed-aktion" onclick={erst_lesen(() => onzutat({ schritt: id, id: null }))}><Symbol name="plus" groesse="1.15em" />Zutat</button>
					{#if schritt.dauer_s === null}<button type="button" class="ed-aktion" onclick={erst_lesen(() => onzeit(id))}><Symbol name="uhr" groesse="1.2em" />Zeit</button>{/if}
					{#if !hitze_text}<button type="button" class="ed-aktion" onclick={erst_lesen(() => onhitze(id))}><Symbol name="hitze" groesse="1.2em" />Hitze</button>{/if}
					{#if !schritt.bildId}<button type="button" class="ed-aktion" onclick={(e) => wahl?.oeffnen(e.currentTarget)}><Symbol name="foto" groesse="1.25em" />Foto</button>{/if}
					{#if wiegbar}<button type="button" class="ed-aktion" onclick={erst_lesen(() => onzutat({ schritt: id, id: null, wiegen: true }))}><Symbol name="waage" groesse="1.2em" />Wiegen</button>{/if}
				{/if}
				<button type="button" class="ed-aktion rechts" aria-label="Schritt {nr}, mehr" onclick={(e) => onmenue(id, e.currentTarget.getBoundingClientRect())}>
					<Symbol name="mehr" groesse="1.4em" />
				</button>
			</div>
		{/if}
	</div>
</div>
<Fotowahl bind:this={wahl} onfoto={foto} />

<style>
	.schrittseite {
		width: 100%;
		max-width: 40rem;
	}

	.fotospalte {
		margin-bottom: var(--raum-4);
	}

	.satz {
		padding-bottom: var(--raum-4);
	}

	.abschnitt {
		padding-bottom: var(--raum-1);
		font-size: var(--hinweis);
		font-weight: 600;
		color: var(--text-zweit);
	}

	.anderes {
		padding-bottom: var(--raum-4);
		font-size: clamp(1.5rem, 1.25rem + 1.2vw, 1.8rem);
		font-weight: 600;
		line-height: 1.28;
	}

	.verben {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.verben button {
		display: block;
		width: 100%;
		min-height: 52px;
		padding: var(--raum-2) 0;
		border: none;
		border-top: 0.5px solid var(--linie-stark);
		border-radius: 0;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-size: 1.35rem;
		font-weight: 600;
		line-height: 1.2;
		text-align: left;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.verben button:active {
		opacity: 0.6;
	}

	/* Breit genug: Foto links, Worte rechts. Gemessen wird der Platz neben der Schrittspalte. */
	@container (min-width: 620px) {
		.mit-foto {
			display: grid;
			grid-template-columns: var(--foto-spalte, 1fr) 1fr;
			gap: var(--raum-6);
			align-items: start;
			max-width: 68rem;
		}

		.fotospalte {
			--fotohoehe: var(--foto-hoch, clamp(16rem, 58vh, 32rem));
			margin: 0;
		}
	}
</style>
