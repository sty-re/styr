<script lang="ts">
	import { hinaus, hinein, schliessbar } from '#lib/dialog';
	import { zuletzt } from '#lib/zuletzt.svelte';
	/**
	 * Kleiner Dialog mit einem Feld, wie die Abfrage "Neuer Ordner" in
	 * iOS (alerts.md: ein Alert darf ein Textfeld tragen). Für "Menge
	 * ändern" aus dem Kontextmenü. Abbrechen links, die Aktion rechts und
	 * fett – alerts.md › Best practices: "Place buttons where people expect".
	 *
	 * Der Dialog sendet selbst nichts ab; er gibt den Wert an `onsichern`.
	 *
	 * Für Eingaben, die der Server prüft (Hauscodes):
	 * `beschaeftigt` sperrt Feld und Aktion, solange der Server arbeitet,
	 * `fehler` steht rot statt des Textes darüber. Mit `pflicht` bleibt
	 * die Aktion grau, solange das Feld leer ist – wie „Hinzufügen“ in
	 * den Systemdialogen.
	 */
	let {
		offen,
		titel,
		text,
		wert = '',
		platzhalter = '',
		aktion = 'Sichern',
		beschaeftigt = false,
		fehler = null,
		pflicht = false,
		onsichern,
		onschliessen
	}: {
		offen: boolean;
		titel: string;
		text?: string;
		wert?: string;
		platzhalter?: string;
		aktion?: string;
		beschaeftigt?: boolean;
		fehler?: string | null;
		/** Ohne Eingabe bleibt die Aktion gesperrt. */
		pflicht?: boolean;
		onsichern: (wert: string) => void;
		onschliessen: () => void;
	} = $props();

	let dialog: HTMLDialogElement | undefined = $state();
	let formular: HTMLFormElement | undefined = $state();
	let feld: HTMLInputElement | undefined = $state();
	let eingabe = $state('');

	/* Beim Hinausgehen steht noch da, was gefragt wurde („Menge für „Milch““). */
	const gezeigt = zuletzt(() => (offen ? { titel, text, fehler } : null));

	$effect(() => {
		if (!dialog || !formular) return;
		if (offen) {
			const war_zu = !dialog.open || dialog.classList.contains('schliesst');
			if (war_zu) eingabe = wert;
			hinein(dialog, formular);
			if (war_zu) requestAnimationFrame(() => feld?.select());
		} else if (dialog.open) void hinaus(dialog, formular);
	});

	/** Schon auf dem Weg hinaus: Escape bricht nicht noch einmal ab. */
	const weg = () => {
		if (offen) onschliessen();
	};

	function absenden(e: SubmitEvent) {
		e.preventDefault();
		if (beschaeftigt || (pflicht && !eingabe.trim())) return;
		onsichern(eingabe.trim());
	}
</script>

<dialog
	class="glas"
	bind:this={dialog}
	use:schliessbar={weg}
	onclose={() => offen && !dialog?.open && onschliessen()}
	aria-labelledby="eingabedialog-titel"
>
	<form bind:this={formular} onsubmit={absenden}>
		<h2 id="eingabedialog-titel">{gezeigt.wert?.titel ?? titel}</h2>
		{#if gezeigt.wert?.fehler}
			<p class="fehler" role="alert">{gezeigt.wert.fehler}</p>
		{:else if gezeigt.wert?.text}
			<p aria-live="polite">{gezeigt.wert.text}</p>
		{/if}
		<input
			bind:this={feld}
			bind:value={eingabe}
			placeholder={platzhalter}
			aria-label={gezeigt.wert?.titel ?? titel}
			autocomplete="off"
			enterkeyhint="done"
			readonly={beschaeftigt}
		/>
		<div class="knoepfe">
			<button type="button" onclick={onschliessen}>Abbrechen</button>
			<button type="submit" class="haupt" disabled={beschaeftigt || (pflicht && !eingabe.trim())}>{aktion}</button>
		</div>
	</form>
</dialog>

<style>
	/*
	 * Form von iOS 26 (2026-12-10): dickes Glas mit großer Ecke, Titel
	 * und Text linksbündig und kräftiger, darunter zwei Kapseln nebenein-
	 * ander – „Abbrechen“ neutral, die Aktion im Akzent, gesperrt grau.
	 * WWDC25 „Meet Liquid Glass“: Schrift „bolder and left-aligned … in
	 * key moments like alerts“; große Knöpfe werden Kapseln. Vorher die
	 * Form bis iOS 18 (mittig, Haarlinien zwischen den Knöpfen).
	 */
	dialog {
		--glas-grund: var(--glas-dick);
		--glas-unschaerfe: 28px;
		/* `.glas` setzt `position: relative`; ein modaler Dialog braucht
		   die eigene Position, sonst landet er nicht in der Mitte. */
		position: fixed;
		/* Mittig über dem Inhalt wie Blatt.svelte; `margin: auto` teilt
		   nur noch den Platz rechts der Seitenleiste. */
		left: var(--seitenleiste-platz, 0px);
		width: min(19rem, calc(100% - 2 * var(--raum-5)));
		padding: var(--raum-5) var(--raum-5) var(--raum-4);
		border: none;
		border-radius: var(--radius-gross);
		color: var(--text);
	}

	dialog::backdrop {
		background: rgb(0 0 0 / 0.3);
	}

	/* Auf und zu wie die Rückfrage in der Mitte (2026-12-14, lib/dialog.ts). */
	@media (prefers-reduced-motion: no-preference) {
		dialog[open] {
			animation: auftauchen 0.2s ease-out;
		}
		dialog[open]::backdrop {
			animation: abdunkeln 0.2s ease-out;
		}
		dialog:global(.schliesst) {
			animation: abtauchen 0.15s ease-in forwards;
		}
		dialog:global(.schliesst)::backdrop {
			animation: aufhellen 0.15s ease-in forwards;
		}
	}

	@keyframes auftauchen {
		from {
			opacity: 0;
			transform: scale(0.96);
		}
	}

	@keyframes abtauchen {
		to {
			opacity: 0;
			transform: scale(0.96);
		}
	}

	@keyframes abdunkeln {
		from {
			opacity: 0;
		}
	}

	@keyframes aufhellen {
		to {
			opacity: 0;
		}
	}

	form {
		display: flex;
		flex-direction: column;
	}

	h2 {
		font-size: var(--koerper);
		font-weight: 700;
	}

	p {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		margin-top: var(--raum-1);
	}

	input {
		margin: var(--raum-4) 0;
		min-height: var(--treffflaeche);
		padding: var(--raum-2) var(--raum-4);
		border: 0.5px solid var(--linie-stark);
		border-radius: var(--radius-rund);
		background: var(--flaeche);
		color: var(--text);
		/* 16 px und mehr, sonst zoomt Safari am iPhone beim Fokus hinein. */
		font: inherit;
		font-size: max(16px, 1em);
	}

	.knoepfe {
		display: grid;
		grid-template-columns: 1fr 1fr;
		gap: var(--raum-2);
	}

	.knoepfe button {
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-3);
		border: none;
		border-radius: var(--radius-rund);
		background: var(--linse);
		color: var(--text);
		font: inherit;
		font-weight: 500;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.knoepfe button:active:not(:disabled) {
		opacity: 0.6;
	}

	.haupt {
		font-weight: 600;
	}

	.knoepfe .haupt {
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font-weight: 600;
	}

	.knoepfe button:disabled {
		background: var(--ruhend);
		color: var(--ruhend-inhalt);
		cursor: default;
	}

	p.fehler {
		color: var(--schwere-kritisch);
	}
</style>
