<script lang="ts">
	/**
	 * Einen bekannten Code bearbeiten: Foto, „Ein Scan zählt“, „Gehört zu“
	 * und „Code löschen“ mit Rückgängig (styr-intern #68, als Komponente seit
	 * 2026-12-06). Steht in einem eigenen Blatt über dem Vorrat und
	 * auf /vorrat/codes; beide Seiten haben die Aktionen aus
	 * lib/server/codes.ts, deshalb geht das Formular an `?/code_aendern`.
	 *
	 * Der Knopf „Sichern“ steht im Kopf des Formblatts. Die Zeilen tragen dessen
	 * Klassen (`blatt-zeile`, `blatt-feld`).
	 */
	import { enhance } from '$app/forms';
	import { blatt_sichern, neu_laden } from '#lib/netz';
	import { zuruecknehmen } from '#lib/rueckgaengig';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { menge_genau } from '#lib/menge';
	import type { ProduktFoto as Foto } from '#lib/server/produktbild';
	import ProduktFoto from './ProduktFoto.svelte';

	let {
		c,
		platzhalter,
		liste,
		vor_loeschen,
		onfertig
	}: {
		c: { id: string; code: string; foto: Foto | null; menge: number; einheit: string };
		/** Wozu der Code jetzt gehört; steht grau im Feld „Gehört zu“. */
		platzhalter: string;
		/** `id` einer `<datalist>` mit bekannten Namen. */
		liste: string;
		vor_loeschen: (loeschen: () => void) => void;
		onfertig: () => void;
	} = $props();

	// svelte-ignore state_referenced_locally
	let je_scan = $state(menge_genau(c.menge, c.einheit));
	let name = $state('');
	let fehler = $state<string | null>(null);
	/** Beim Melden ist `c` vielleicht schon weg. */
	// svelte-ignore state_referenced_locally
	const { code } = c;
</script>

<form
	id="codeformular"
	class="code-form"
	method="POST"
	action="?/code_aendern"
	use:enhance={blatt_sichern(`Der Code ${code}`, {
		im_blatt: ({ result }) => {
			if (result.type === 'failure') fehler = String((result.data as { fehler?: string } | undefined)?.fehler ?? 'Das hat nicht geklappt.');
			else onfertig();
		},
		melden: ({ result, action }) => {
			// „Code löschen“ (formaction) gibt die Zeile zurück: mit Rückgängig.
			const weg = result.type === 'success' ? result.data?.geloescht : undefined;
			if (!Array.isArray(weg) || weg.length === 0) return;
			hinweis_zeigen({
				text: `Code ${code} gelöscht`,
				rueckgaengig: zuruecknehmen('code_wiederherstellen', { zeilen: JSON.stringify(weg) }, `Der Code ${code}`, action.pathname)
			});
		}
	})}
>
	<input type="hidden" name="id" value={c.id} />
	<div class="blatt-zeile code-foto" data-sofort>
		<ProduktFoto produktId={c.id} foto={c.foto} groesse={72} aenderbar quelle_zeigen ongeaendert={neu_laden} />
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
		<button type="submit" class="textknopf treffziel rot" formaction="?/code_loeschen" formnovalidate onclick={(e) => {
			e.preventDefault();
			const knopf = e.currentTarget;
			vor_loeschen(() => knopf.form?.requestSubmit(knopf));
		}}>Code löschen</button>
	</div>
</form>

<style>
	.code-form {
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
		padding: var(--raum-2);
	}
	.textknopf {
		background: none;
		border: none;
		color: var(--akzent);
		font-size: var(--unterzeile);
		cursor: pointer;
		padding: var(--raum-1) var(--raum-2);
	}
	.textknopf.rot {
		color: var(--schwere-kritisch);
	}
</style>
