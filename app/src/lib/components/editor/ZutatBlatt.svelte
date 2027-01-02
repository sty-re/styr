<script lang="ts" module>
	/** Welche Zutat offen ist. `id` null: eine neue. `wiegen`: gleich mit der Waage. */
	export type Zutatwahl = { schritt: string | null; id: string | null; wiegen?: boolean };
</script>

<script lang="ts">
	import { statusmeldung } from '#lib/statusmeldung';
	/**
	 * Eine Zutat: Name, große Menge, Einheit. Alles gilt sofort, zurück
	 * geht es mit Rückgängig. Nur der Name wartet, bis das Feld verlassen
	 * ist: Erst dann sucht oder legt Styr das Lebensmittel an, sonst gäbe es
	 * danach ein „Tom“ und ein „Toma“.
	 *
	 * Gewogen wird über den Unterschied: Was beim Antippen auf der Waage
	 * steht, ist die Schüssel.
	 */
	import { tick } from 'svelte';
	import { eingabe_zerlegen, name_aufraeumen, type Bekanntes } from '#lib/eingabe';
	import { einheit_fuer } from '#lib/menge';
	import { stelle_von, zutat_entfernen, zutat_setzen, zutat_umhaengen } from '#lib/rezept_bearbeiten';
	import { neue_zutat, type Zutatzeile } from '#lib/rezept_dokument';
	import type { RezeptEditor } from '#lib/rezept_editor.svelte';
	import { menge_weiter } from '#lib/schrittweite';
	import { stelle_halten } from '#lib/stelle';
	import { kurz_text } from '#lib/verben';
	import { waage_hoeren, type Waagenblick } from '#lib/waage.svelte';
	import { zuletzt } from '#lib/zuletzt.svelte';
	import Formblatt from '../Formblatt.svelte';
	import Schalter from '../Schalter.svelte';
	import Symbol from '../Symbol.svelte';
	import Vorschlagsfeld from '../Vorschlagsfeld.svelte';
	import Zahlfeld from './Zahlfeld.svelte';
	import { neue_id } from '#lib/uuid';

	let {
		editor,
		wahl,
		bekannte,
		blick,
		onschliessen
	}: {
		editor: RezeptEditor;
		wahl: Zutatwahl | null;
		bekannte: readonly Bekanntes[];
		/** Die gekoppelte Küchenwaage, sonst null. */
		blick: Waagenblick | null;
		onschliessen: () => void;
	} = $props();

	const EINHEITEN = ['g', 'kg', 'ml', 'l', 'EL', 'TL', 'Prise', 'Stück', 'Dose', 'Packung', 'Becher', 'Glas', 'Zehe', 'Bund', 'Scheibe', 'Tasse', 'Zweig'];

	let id = $state('');
	let schritt = $state<string | null>(null);
	let name = $state('');
	/** Der Name, wie er zuletzt übernommen wurde. Der Server kann ihn danach anpassen („Zwiebel“ → „Zwiebeln“). */
	let benannt = '';
	let namensfeld: Vorschlagsfeld | undefined = $state();
	/** Was auf der Waage stand, als das Wiegen begann. null: Es wird nicht gewogen. */
	let tara = $state<number | null>(null);

	const finden = (welche: string) =>
		[editor.dok.zutaten, ...editor.dok.schritte.map((s) => s.zutaten)].flatMap((l) => l).find((z) => z.id === welche) ?? null;
	const zutat = $derived(finden(id));
	const gezeigt = zuletzt(() => (wahl ? zutat : null));
	const z = $derived(wahl ? zutat : gezeigt.wert);

	$effect(() => {
		if (!wahl) return;
		const w = wahl;
		tick().then(() => beginnen(w.schritt, w.id, w.wiegen ?? false));
	});

	function beginnen(an: string | null, welche: string | null, gleich_wiegen: boolean) {
		id = welche ?? neue_id();
		schritt = an;
		name = benannt = finden(id)?.name ?? '';
		tara = gleich_wiegen ? (gewicht?.g ?? 0) : null;
		if (!welche) namensfeld?.fokus();
	}

	function setzen(teil: Partial<Zutatzeile>, gruppe?: string) {
		editor.aendern((d) => zutat_setzen(d, schritt, { ...(finden(id) ?? neue_zutat({ id })), ...teil }), gruppe && `${gruppe}:${id}`);
	}

	/** Der getippte Name als Zutat, „500 g Mehl“ mit Menge. null: Es steht kein neuer da. */
	function getippte(): Zutatzeile | null {
		const getippt = name.trim();
		const alt = finden(id);
		if (!getippt || getippt === alt?.name || (alt && getippt === benannt)) return null;
		const e = eingabe_zerlegen(getippt);
		return { ...(alt ?? neue_zutat({ id })), name: name_aufraeumen(e.name), lebensmittelId: null, ...(e.menge === null ? {} : { menge: e.menge, einheit: e.einheit }) };
	}
	/** Was im Feld steht und noch nicht gilt, falls iOS die App gleich beendet. */
	export const offenes = () => {
		const zutat = wahl && getippte();
		return zutat ? { schritt, zutat } : null;
	};
	/** Der Name gilt. */
	function name_nehmen() {
		const neu = getippte();
		name = benannt = neu?.name ?? finden(id)?.name ?? '';
		if (neu) editor.aendern((d) => zutat_setzen(d, schritt, neu));
	}

	function schliessen() {
		name_nehmen();
		// Gewogen, aber nie benannt: Das sagt niemandem etwas.
		const da = finden(id);
		if (da && !da.name) editor.aendern((d) => zutat_entfernen(d, schritt, id));
		tara = null;
		onschliessen();
	}

	function weitere(knopf: HTMLElement) {
		// Das Blatt wird kleiner, und der Knopf geht. Ein zweiter Klick träfe sonst daneben und schlösse es.
		stelle_halten(knopf, knopf.closest('dialog')!);
		name_nehmen();
		beginnen(schritt, null, false);
	}

	/* --- Waage --------------------------------------------------------- */
	const gewicht = $derived(blick?.sicht?.gewicht ?? null);
	const wiegbar = $derived(!!blick?.sicht && blick.sicht.verbunden > 0 && !!gewicht);
	const netto = $derived(tara === null || !gewicht ? null : Math.max(0, Math.round(gewicht.g - tara)));
	$effect(() => {
		if (blick && wahl) return waage_hoeren(blick);
	});
	$effect(() => {
		// Reißt die Waage ab, bleibt das letzte Gewicht als getippte Menge stehen.
		if (tara !== null && !wiegbar) tara = null;
	});
	function gewogen() {
		if (netto) setzen({ menge: netto, einheit: 'g' });
		tara = null;
		if (!z?.name) namensfeld?.fokus();
	}

	const einheiten = $derived(z?.einheit && !EINHEITEN.includes(z.einheit) ? [z.einheit, ...EINHEITEN] : EINHEITEN);
	const schritte = $derived(editor.dok.schritte.filter((s) => !s.unterrezept));
</script>

<Formblatt tippen={!!wahl && !wahl.id && !wahl.wiegen} offen={wahl !== null} titel="Zutat" klein onschliessen={schliessen} onweg={gezeigt.leeren}>
	{#snippet links()}
		{#if z?.name}<button type="button" class="kopfknopf" onclick={(e) => weitere(e.currentTarget)}><Symbol name="plus" groesse="1em" />&nbsp;Weitere</button>{/if}
	{/snippet}
	{#snippet rechts()}
		<button type="button" class="kopfknopf fett" onclick={schliessen}>Fertig</button>
	{/snippet}

	<Vorschlagsfeld bind:this={namensfeld} bind:wert={name} {bekannte} platzhalter="500 g Mehl" beschriftung="Zutat" onwahl={name_nehmen} onverlassen={() => wahl && name_nehmen()} />

	{#if tara !== null}
		<div class="waage" use:statusmeldung data-stumm={gewicht?.stabil ? undefined : ''}>
			<span class="gramm" class:blass={!gewicht?.stabil}>{(netto ?? 0).toLocaleString('de-DE')}<span class="g">g</span></span>
		</div>
		<div class="ed-aktionen wiegen">
			<button type="button" class="ed-aktion" onclick={() => (tara = gewicht?.g ?? 0)}><Symbol name="wiederholen" groesse="1.2em" />Auf null</button>
			<button type="button" class="ed-voll" disabled={!netto} onclick={gewogen}>Übernehmen</button>
		</div>
	{:else if z?.name || z?.menge != null}
		<Zahlfeld
			wert={z.menge}
			beschriftung={`Menge ${z.name}${z.einheit ? ` in ${z.einheit}` : ''}`}
			weiter={menge_weiter(z.einheit)}
			onwert={(menge) => setzen({ menge }, 'menge')}
		>
			<select
				class="einheit"
				aria-label="Einheit"
				value={z.einheit ?? ''}
				onchange={(e) => setzen({ einheit: e.currentTarget.value || null })}
			>
				<option value="">ohne Einheit</option>
				{#each einheiten as e (e)}<option value={e}>{einheit_fuer(z.menge ?? 1, e)}</option>{/each}
			</select>
		</Zahlfeld>

		{#if wiegbar}
			<button type="button" class="ed-zeile" onclick={() => (tara = gewicht?.g ?? 0)}>
				<span>Mit der Waage wiegen</span><span class="akzent"><Symbol name="waage" groesse="1.5em" /></span>
			</button>
		{/if}
		<div class="ed-schalter">
			<Schalter text="Rechnet mit den Portionen" bind:checked={() => z.skaliert, (skaliert) => setzen({ skaliert })} />
		</div>
		<label class="ed-zeile">
			<span>Ersatz</span>
			<input
				value={z.ersatz ?? ''}
				placeholder="Margarine"
				maxlength="200"
				autocomplete="off"
				enterkeyhint="done"
				oninput={(e) => setzen({ ersatz: e.currentTarget.value || null }, 'ersatz')}
				onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
			/>
		</label>
		{#if schritt === null && schritte.length > 0}
			<label class="ed-zeile">
				<span>Schritt</span>
				<select
					value=""
					onchange={(e) => {
						const nach = e.currentTarget.value;
						if (!nach) return;
						editor.aendern((d) => zutat_umhaengen(d, z, null, nach));
						schritt = nach;
					}}
				>
					<option value="">keiner</option>
					{#each schritte as s (s.id)}<option value={s.id}>{stelle_von(editor.dok, s.id) + 1}. {kurz_text(s.text)}</option>{/each}
				</select>
			</label>
		{/if}
		<button
			type="button"
			class="ed-zeile ed-rot"
			onclick={() => {
				editor.aendern((d) => zutat_entfernen(d, schritt, id));
				name = '';
				onschliessen();
			}}
		>
			<span>Entfernen</span>
		</button>
	{/if}
</Formblatt>

<style>
	.einheit {
		min-height: 44px;
		padding: 0 var(--raum-3);
		border: none;
		background: none;
		color: var(--akzent);
		font: inherit;
		font-size: 1.2rem;
		font-weight: 600;
		text-align: center;
		text-align-last: center;
		cursor: pointer;
	}

	.akzent {
		display: flex;
		color: var(--akzent);
	}

	.waage {
		padding: var(--raum-4) 0 var(--raum-5);
		text-align: center;
	}

	.gramm {
		font-family: var(--schrift-menge);
		font-size: 4.4rem;
		font-weight: 700;
		line-height: 1.1;
		letter-spacing: -0.03em;
		font-variant-numeric: tabular-nums;
		color: var(--akzent);
	}

	.gramm.blass {
		opacity: 0.55;
	}

	.g {
		margin-left: 0.15em;
		font-size: 0.45em;
		letter-spacing: 0;
	}

	.wiegen {
		justify-content: space-between;
		align-items: center;
		padding-top: var(--raum-4);
	}
</style>
