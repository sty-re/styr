<script lang="ts">
	/**
	 * Einen bekannten Code bearbeiten: Foto, „Ein Scan zählt“, „Gehört zu“
	 * und „Code löschen“ mit Rückgängig (styr-intern #68, als Komponente seit
	 * 2026-12-06). Steht im Blatt „Vorrat ändern“ und im Blatt der Seite
	 * /vorrat/codes; beide Seiten haben die Aktionen aus
	 * lib/server/codes.ts, deshalb geht das Formular an `?/code_aendern`.
	 *
	 * Nur innerhalb eines `Blatt` benutzen: Die Zeilen tragen dessen
	 * Klassen (`blatt-zeile`, `blatt-feld`).
	 */
	import { enhance } from '$app/forms';
	import { absenden, netz_sicher } from '#lib/netz';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { einheit_fuer, zahl_zeigen } from '#lib/menge';
	import type { ProduktFoto as Foto } from '#lib/server/produktbild';
	import { invalidateAll } from '$app/navigation';
	import ProduktFoto from './ProduktFoto.svelte';

	let {
		c,
		platzhalter,
		liste,
		onfertig
	}: {
		c: { id: string; code: string; foto: Foto | null; menge: number; einheit: string };
		/** Wozu der Code jetzt gehört; steht grau im Feld „Gehört zu“. */
		platzhalter: string;
		/** `id` einer `<datalist>` mit bekannten Namen. */
		liste: string;
		onfertig: () => void;
	} = $props();

	// svelte-ignore state_referenced_locally
	let je_scan = $state(`${zahl_zeigen(c.menge)} ${einheit_fuer(c.menge, c.einheit)}`);
	let name = $state('');
	let fehler = $state<string | null>(null);
</script>

<form
	class="code-form"
	method="POST"
	action="?/code_aendern"
	use:enhance={netz_sicher(`Der Code ${c.code}`, async ({ result, update }) => {
		if (result.type === 'failure') {
			fehler = String((result.data as { fehler?: string } | undefined)?.fehler ?? 'Das hat nicht geklappt.');
			return;
		}
		onfertig();
		await update({ reset: false });
		// „Code löschen“ (formaction) gibt die Zeile zurück: mit Rückgängig.
		const weg = result.type === 'success' ? result.data?.geloescht : undefined;
		if (Array.isArray(weg) && weg.length > 0) {
			hinweis_zeigen({
				text: `Code ${c.code} gelöscht`,
				rueckgaengig: async () => {
					await absenden('code_wiederherstellen', { zeilen: JSON.stringify(weg) }, `Der Code ${c.code}`);
				}
			});
		}
	})}
>
	<input type="hidden" name="id" value={c.id} />
	<div class="blatt-zeile code-foto">
		<ProduktFoto produktId={c.id} foto={c.foto} groesse={72} aenderbar quelle_zeigen ongeaendert={() => invalidateAll()} />
		<span class="code-foto-text">{c.foto ? 'Foto antippen, um es zu ersetzen.' : 'Foto antippen, um eins aufzunehmen.'}</span>
	</div>
	<label class="blatt-zeile">
		<span>Ein Scan zählt</span>
		<input class="blatt-feld" name="je_scan" bind:value={je_scan} placeholder="1 Dose" autocomplete="off" />
	</label>
	<label class="blatt-zeile">
		<span>Gehört zu</span>
		<input class="blatt-feld" name="name" list={liste} bind:value={name} placeholder={platzhalter} autocomplete="off" />
	</label>
	{#if fehler}<p class="blatt-fussnote blatt-fehler" role="alert">{fehler}</p>{/if}
	<div class="code-knoepfe">
		<button type="submit" class="textknopf stark">Sichern</button>
		<button type="submit" class="textknopf rot" formaction="?/code_loeschen" formnovalidate>Code löschen</button>
	</div>
</form>

<style>
	.code-form {
		border-top: 0.5px solid var(--linie);
		background: var(--flaeche-tief, transparent);
	}
	.code-foto {
		justify-content: flex-start !important;
		gap: var(--raum-3);
		padding-block: var(--raum-3);
	}
	.code-foto-text {
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}
	.code-knoepfe {
		display: flex;
		justify-content: space-between;
		padding: 0 var(--raum-2) var(--raum-2);
	}
	.textknopf {
		background: none;
		border: none;
		color: var(--akzent);
		font-size: var(--unterzeile);
		cursor: pointer;
		padding: var(--raum-1) var(--raum-2);
		min-height: var(--treffflaeche-eng);
	}
	.textknopf.stark {
		font-weight: 600;
	}
	.textknopf.rot {
		color: var(--signal-leer);
	}
</style>
