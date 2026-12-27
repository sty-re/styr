<script lang="ts">
	import { tick, untrack } from 'svelte';
	import { nach_dem_tipp } from '#lib/nach_dem_tipp';
	import { stelle_danach } from '#lib/satz_lesen';
	import { ist_langer_text } from '#lib/text_lesen';

	/**
	 * Großer Text, den man direkt ändert: der Satz eines Schritts und der
	 * Name des Rezepts. Wächst mit dem Inhalt; dafür trägt ein unsichtbarer
	 * Text dahinter dieselbe Schrift.
	 */
	let {
		wert,
		beschriftung,
		platzhalter = '',
		gross = false,
		hoechstens = 2000,
		oninput,
		onbeginn,
		onverlassen,
		onenter,
		onanfang,
		oneinfuegen
	}: {
		wert: string;
		beschriftung: string;
		platzhalter?: string;
		/** So groß wie ein Seitentitel. */
		gross?: boolean;
		hoechstens?: number;
		oninput: (text: string) => void;
		onbeginn?: () => void;
		onverlassen?: () => void;
		/** Enter, mit der Stelle im Text. Umbrüche gibt es im Satz nicht. */
		onenter?: (stelle: number) => void;
		/** Löschen ganz am Anfang. true: ist erledigt. */
		onanfang?: () => boolean;
		/** Eingefügt wurde mehr als ein Satz, etwa ein ganzes Rezept. Es kommt dann nicht ins Feld. */
		oneinfuegen?: (text: string) => void;
	} = $props();

	let feld: HTMLTextAreaElement | undefined = $state();
	/** Wo der Cursor zuletzt stand, auch nachdem das Feld verlassen ist. */
	let zuletzt = $state<number | null>(null);

	export function fokus(stelle = wert.length) {
		feld?.focus({ preventScroll: false });
		feld?.setSelectionRange(stelle, stelle);
	}
	export const cursor = () => zuletzt;
	/** Hier steht jetzt ein anderer Satz. Das Feld bleibt dasselbe, sonst klappte am Telefon die Tastatur zu. */
	export const anderer_satz = () => (zuletzt = null);
	/** Wo der Cursor gerade steht. null: nicht in diesem Feld. */
	export const schreibt_an = () => (feld && document.activeElement === feld ? feld.selectionStart : null);

	/* Aus „500 g Mehl sieben, rühren“ wird „Mehl sieben, rühren“: Der Cursor bleibt vor „rühren“, dort teilt „Teilen“. */
	$effect.pre(() => {
		const neu = wert;
		untrack(() => {
			if (feld && zuletzt !== null && feld.value !== neu) zuletzt = stelle_danach(feld.value, neu, zuletzt);
		});
	});

	function taste(e: KeyboardEvent & { currentTarget: HTMLTextAreaElement }) {
		if (e.isComposing) return;
		if (e.key === 'Enter' && !e.shiftKey) {
			e.preventDefault();
			onenter?.(e.currentTarget.selectionStart);
		} else if (e.key === 'Backspace' && e.currentTarget.selectionStart === 0 && e.currentTarget.selectionEnd === 0) {
			if (onanfang?.()) e.preventDefault();
		}
	}
</script>

<div class="satzfeld" class:gross data-wert={wert || platzhalter}>
	<textarea
		bind:this={feld}
		value={wert}
		placeholder={platzhalter}
		aria-label={beschriftung}
		maxlength={hoechstens}
		rows="1"
		autocapitalize="sentences"
		enterkeyhint="next"
		oninput={(e) => {
			// Eingefügtes mit Umbrüchen wird ein Satz.
			const t = e.currentTarget.value.replace(/\s*\n\s*/g, ' ');
			if (t !== e.currentTarget.value) e.currentTarget.value = t;
			oninput(t);
			// Hat der Empfänger gekürzt, zeigt das Feld, was gilt.
			void tick().then(() => feld && feld.value !== wert && (feld.value = wert));
		}}
		onpaste={(e) => {
			const t = e.clipboardData?.getData('text/plain') ?? '';
			if (!oneinfuegen || !ist_langer_text(t)) return;
			e.preventDefault();
			oneinfuegen(t);
		}}
		onfocus={() => onbeginn?.()}
		onblur={() => nach_dem_tipp(() => onverlassen?.())}
		onselect={(e) => (zuletzt = e.currentTarget.selectionStart)}
		onkeyup={(e) => (zuletzt = e.currentTarget.selectionStart)}
		onpointerup={(e) => (zuletzt = e.currentTarget.selectionStart)}
		onkeydown={taste}
	></textarea>
</div>

<style>
	.satzfeld {
		display: grid;
		font-size: clamp(1.5rem, 1.25rem + 1.2vw, 1.8rem);
		font-weight: 600;
		line-height: 1.28;
		letter-spacing: -0.01em;
	}

	.satzfeld.gross {
		font-size: clamp(1.9rem, 1.6rem + 1.4vw, 2.4rem);
		font-weight: 700;
		line-height: 1.18;
		letter-spacing: -0.02em;
	}

	.satzfeld::after,
	textarea {
		grid-area: 1 / 1;
		min-width: 0;
		margin: 0;
		padding: 0;
		border: none;
		font: inherit;
		letter-spacing: inherit;
		overflow-wrap: anywhere;
		white-space: pre-wrap;
	}

	.satzfeld::after {
		/* Das Leerzeichen hält die letzte Zeile offen. */
		content: attr(data-wert) ' ';
		visibility: hidden;
	}

	textarea {
		width: 100%;
		height: 100%;
		resize: none;
		overflow: hidden;
		background: none;
		color: var(--text);
		outline: none;
		caret-color: var(--akzent);
	}

	textarea::placeholder {
		color: var(--text-zweit);
		opacity: 1;
	}
</style>
