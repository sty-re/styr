<script lang="ts">
	/**
	 * Schalter-Zeile wie in den iOS-Einstellungen, als echte Checkbox mit
	 * `role="switch"` – VoiceOver sagt "Schalter, an". toggles.md: das
	 * Systemgruen (aus der Torterei, 2026-12-04), Lage des Knopfs als zweiter Traeger neben der Farbe.
	 */
	let { text, name, checked = $bindable(false), disabled = false }: { text: string; name?: string; checked?: boolean; disabled?: boolean } =
		$props();
</script>

<label class="zeile" class:gesperrt={disabled}>
	<span>{text}</span>
	<!-- `switch` (Safari 17.4+): der Systemschalter, der auf dem iPhone von
	     selbst haptisch rückmeldet (playing-haptics.md). Als Spread, weil die
	     Typen das Attribut noch nicht kennen. -->
	<input type="checkbox" role="switch" {...{ switch: true }} bind:checked {name} {disabled} />
</label>

<style>
	/* Eigene Zeile: Styr hat keine globale .zeile, jede Seite stylt ihre selbst. */
	label {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-4);
		min-height: var(--zeile);
		padding: var(--raum-2) var(--raum-4);
		font-size: var(--koerper);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	/* Maße aus iOS 27: Spur 64 × 28, Griff 39 × 24, ringsum 2 px. Die Spur ist
	   durchscheinend wie `systemFill` und stimmt so auf jeder Karte. */
	input {
		appearance: none;
		-webkit-appearance: none;
		position: relative;
		flex: 0 0 auto;
		width: 64px;
		height: 28px;
		margin: 0;
		border-radius: var(--radius-rund);
		background: rgb(120 120 128 / 0.2);
		cursor: pointer;
	}

	input::after {
		content: '';
		position: absolute;
		top: 2px;
		left: 2px;
		width: 39px;
		height: 24px;
		border-radius: inherit;
		background: #fff;
		box-shadow: 0 1px 4px rgb(0 0 0 / 0.16);
	}

	input:checked {
		background: #34c759;
	}

	input:checked::after {
		translate: 21px 0;
	}

	@media (prefers-color-scheme: dark) {
		input {
			background: rgb(120 120 128 / 0.36);
		}
		input:checked {
			background: #30d158;
		}
	}

	/* Ohne Farbe zu erkennen: ein Rand um die Spur. */
	@media (prefers-contrast: more) {
		input {
			box-shadow: inset 0 0 0 1px var(--linie);
		}
	}

	/* Gesperrt sichtbar abgeblendet, wie in den iOS-Einstellungen
	   (styr-intern #47). Vorher sah er aus wie ein bedienbarer, der aus ist. */
	label.gesperrt {
		cursor: default;
		color: var(--text-zweit);
	}
	input:disabled {
		opacity: 0.4;
		cursor: default;
	}

	/* Unter dem Finger wird der Griff etwas größer, beim Umspringen gleitet er mit
	   leichter Feder. Keine `linear()`-Kurve, die läuft auf iOS nicht flüssig. */
	@media (prefers-reduced-motion: no-preference) {
		input {
			transition: background-color 0.25s ease;
		}
		input::after {
			transition:
				translate 0.4s cubic-bezier(0.3, 1.3, 0.5, 1),
				scale 0.2s ease-out;
		}
		label:not(.gesperrt):active input::after {
			scale: 1.1;
		}
	}
</style>
