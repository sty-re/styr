<script lang="ts">
	/** Woher das Rezept kommt und was es ist: beides selten, deshalb hinter „…“. */
	import type { RezeptEditor } from '#lib/rezept_editor.svelte';
	import Formblatt from '../Formblatt.svelte';

	let { editor, offen, onschliessen }: { editor: RezeptEditor; offen: boolean; onschliessen: () => void } = $props();
</script>

<Formblatt {offen} titel="Quelle und Beschreibung" klein {onschliessen}>
	{#snippet rechts()}
		<button type="button" class="kopfknopf fett" onclick={onschliessen}>Fertig</button>
	{/snippet}
	<label class="feld">
		<span>Quelle</span>
		<input
			value={editor.dok.quelle ?? ''}
			placeholder="Oma, ein Buch oder ein Link"
			maxlength="2000"
			autocomplete="off"
			enterkeyhint="done"
			oninput={(e) => editor.aendern((d) => ({ ...d, quelle: e.currentTarget.value || null }), 'quelle')}
		/>
	</label>
	<label class="feld">
		<span>Beschreibung</span>
		<textarea
			rows="4"
			value={editor.dok.beschreibung ?? ''}
			placeholder="Was man vorher wissen sollte"
			maxlength="2000"
			oninput={(e) => editor.aendern((d) => ({ ...d, beschreibung: e.currentTarget.value || null }), 'beschreibung')}
		></textarea>
	</label>
</Formblatt>

<style>
	.feld {
		display: block;
		padding: var(--raum-3) 0 var(--raum-2);
	}

	.feld + .feld {
		border-top: 0.5px solid var(--linie-stark);
	}

	span {
		font-size: var(--unterzeile);
		font-weight: 600;
		color: var(--text-zweit);
	}

	input,
	textarea {
		display: block;
		width: 100%;
		min-height: 44px;
		padding: var(--raum-1) 0;
		border: none;
		background: none;
		outline: none;
		color: var(--text);
		font: inherit;
		font-size: 1.12rem;
		resize: none;
	}

	input::placeholder,
	textarea::placeholder {
		color: var(--text-dritt);
	}
</style>
