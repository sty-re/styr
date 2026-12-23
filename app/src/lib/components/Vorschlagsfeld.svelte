<script lang="ts">
	/**
	 * Ein Eingabefeld, das beim Tippen bekannte Lebensmittel vorschlägt.
	 *
	 * Gebaut am 2026-11-16 für die Einkaufsliste, am 2026-11-17 für die
	 * Rezeptzutaten herausgelöst – beide Stellen wollen dasselbe: "500 g
	 * mil" tippen und mit einem Griff "500 g Milch" eintragen. Ein
	 * zweiter Nachbau wäre eine zweite Stelle, an der das Verhalten
	 * auseinanderläuft.
	 *
	 * Das Feld bringt sein **Formular** selbst mit, weil die schwebende
	 * Vorschlagsliste ein Geschwister des Formulars sein muss und nicht
	 * darin stehen darf. Die Seite gibt nur die Aktion vor.
	 *
	 * Bedienung nach dem Combobox-Muster: `role="combobox"` am Feld,
	 * `role="listbox"`/`option` an den Vorschlägen, Pfeiltasten und
	 * Eingabetaste am Mac, Escape klappt zu. **Ohne Auswahl trägt die
	 * Eingabetaste das Getippte ein wie bisher** – ein Vorschlag drängt
	 * sich nicht vor.
	 *
	 * Mit `onwahl` statt `aktion` (Rezepteditor) geht nichts an den Server:
	 * Das Getippte kommt dort an, und das Feld steht ohne Kapsel und Knopf.
	 */
	import { tick } from 'svelte';
	import type { Action } from 'svelte/action';
	import { enhance } from '$app/forms';
	import { eingabe_zerlegen, treffer_finden, type Bekanntes } from '#lib/eingabe';
	import { NEU, netz_sicher } from '#lib/netz';
	import Symbol from './Symbol.svelte';

	let {
		aktion,
		onwahl,
		onverlassen,
		platzhalter,
		beschriftung,
		knopf = 'Hinzufügen',
		bekannte,
		ausgeschlossen = new Set<string>(),
		wert = $bindable('')
	}: {
		/** Die Formularaktion, etwa "?/hinzufuegen". */
		aktion?: string;
		/** Statt einer Aktion: Enter oder ein Vorschlag, mit dem ganzen Text. */
		onwahl?: (text: string) => void;
		/** Das Feld ist verlassen. */
		onverlassen?: () => void;
		platzhalter: string;
		/** Was die Vorlesestimme zum Feld sagt. */
		beschriftung: string;
		/** Beschriftung des runden Knopfes für die Vorlesestimme. */
		knopf?: string;
		bekannte: readonly Bekanntes[];
		/** Namen (klein geschrieben), die nicht vorgeschlagen werden. */
		ausgeschlossen?: Set<string>;
		wert?: string;
	} = $props();

	let feld: HTMLInputElement | undefined = $state();
	let formular: HTMLFormElement | undefined = $state();

	/* Die Liste hängt am Fokus, lässt sich mit Escape zuklappen und
	   klappt beim nächsten Buchstaben wieder auf. */
	let hat_fokus = $state(false);
	let zugeklappt = $state(false);

	/* Wer schon tippt, bevor Svelte die Seite übernommen hat, hat den
	   Fokus längst – ein focus-Ereignis kommt dann nie an, und die
	   Vorschläge blieben aus, bis man das Feld einmal verlässt (#UX-5,
	   2026-12-15). Deshalb beim Einhängen selbst nachsehen. */
	$effect(() => {
		if (feld && document.activeElement === feld) hat_fokus = true;
	});
	let aktiv = $state(-1);

	const zerlegt = $derived(eingabe_zerlegen(wert));

	/** Aus "2 Liter mil" wird "2 l" – das bleibt beim Übernehmen stehen. */
	const praefix = $derived(
		[zerlegt.menge !== null ? String(zerlegt.menge).replace('.', ',') : null, zerlegt.einheit]
			.filter(Boolean)
			.join(' ')
	);

	const treffer = $derived(
		treffer_finden(
			zerlegt.name,
			bekannte.filter((l) => !ausgeschlossen.has(l.name.toLowerCase()))
		)
	);

	const zeigt_vorschlaege = $derived(hat_fokus && !zugeklappt && treffer.length > 0);

	/**
	 * Übernimmt einen Vorschlag und trägt ihn gleich ein.
	 *
	 * Das `await tick()` ist nicht kosmetisch: `requestSubmit()` liest
	 * den Wert aus dem DOM, und der neue Wert steht dort erst, wenn
	 * Svelte die Änderung geschrieben hat. Ohne das Warten ging beim
	 * Tippen von "500 g mil" und einem Griff auf "Milch" tatsächlich
	 * **"Mil"** an den Server – samt neu angelegtem Lebensmittel. Am
	 * 2026-11-17 im Rezept aufgefallen; die Einkaufsliste trug denselben
	 * Fehler von Anfang an, nur fiel er dort nie auf.
	 */
	async function uebernehmen(name: string) {
		wert = [praefix, name].filter(Boolean).join(' ');
		aktiv = -1;
		await tick();
		formular?.requestSubmit();
	}

	const senden: Action<HTMLFormElement> = (el) => {
		if (!onwahl)
			return enhance(
				el,
				netz_sicher(
					() => `„${wert.trim()}“`,
					async ({ update }) => {
						await update({ reset: true });
						wert = '';
						aktiv = -1;
						feld?.focus();
					},
					NEU
				)
			);
		const absenden = (e: SubmitEvent) => {
			e.preventDefault();
			if (wert.trim()) onwahl(wert.trim());
			zugeklappt = true;
		};
		el.addEventListener('submit', absenden);
		return { destroy: () => el.removeEventListener('submit', absenden) };
	};

	export function fokus() {
		feld?.focus();
	}

	function tastatur(e: KeyboardEvent) {
		if (e.key === 'Escape') {
			// Im Blatt schließt Escape erst die Vorschläge, dann das Blatt.
			if (onwahl && zeigt_vorschlaege) e.preventDefault();
			zugeklappt = true;
			aktiv = -1;
			return;
		}
		if (!zeigt_vorschlaege) return;
		if (e.key === 'ArrowDown') {
			e.preventDefault();
			aktiv = (aktiv + 1) % treffer.length;
		} else if (e.key === 'ArrowUp') {
			e.preventDefault();
			aktiv = aktiv <= 0 ? treffer.length - 1 : aktiv - 1;
		} else if (e.key === 'Enter' && aktiv >= 0) {
			e.preventDefault();
			uebernehmen(treffer[aktiv].name);
		}
	}
</script>

<div class="feld">
	<form
		method="POST"
		action={aktion}
		class="eingabe"
		class:schlicht={!!onwahl}
		bind:this={formular}
		use:senden
	>
		<label class="nur-vorlesen" for="vorschlagsfeld">{beschriftung}</label>
		<input
			id="vorschlagsfeld"
			name="eingabe"
			bind:this={feld}
			bind:value={wert}
			placeholder={platzhalter}
			autocomplete="off"
			autocapitalize="sentences"
			enterkeyhint="done"
			maxlength="200"
			role="combobox"
			aria-controls="vorschlagsliste"
			aria-expanded={zeigt_vorschlaege}
			aria-autocomplete="list"
			aria-activedescendant={aktiv >= 0 ? `vorschlag-${aktiv}` : undefined}
			oninput={() => {
				zugeklappt = false;
				aktiv = -1;
			}}
			onfocus={() => (hat_fokus = true)}
			onblur={() => {
				hat_fokus = false;
				onverlassen?.();
			}}
			onkeydown={tastatur}
		/>
		{#if !onwahl}
			<button
				type="submit"
				class:bereit={wert.trim().length > 0}
				disabled={wert.trim().length === 0}
				aria-label={knopf}
			>
				<Symbol name="plus" groesse="1.3em" />
			</button>
		{/if}
	</form>

	{#if zeigt_vorschlaege}
		<ul class="vorschlaege" class:schlicht={!!onwahl} id="vorschlagsliste" role="listbox" aria-label="Vorschläge">
			{#each treffer as t, i (t.name)}
				<li role="presentation">
					<!-- pointerdown abfangen: sonst verliert das Feld den Fokus,
					     die Liste klappt zu und der Klick landet im Leeren. -->
					<button
						type="button"
						role="option"
						id="vorschlag-{i}"
						class="vorschlag"
						class:ausgewaehlt={i === aktiv}
						aria-selected={i === aktiv}
						tabindex="-1"
						onpointerdown={(e) => e.preventDefault()}
						onclick={() => uebernehmen(t.name)}
					>
						<span class="chip-plus"><Symbol name="plus" groesse="14px" /></span>
						{#if praefix}<span class="menge">{praefix}</span>{/if}
						<span class="name">{t.name}</span>
					</button>
				</li>
			{/each}
		</ul>
	{/if}
</div>

<style>
	/*
	 * Die Vorschläge liegen über der Liste, statt sie nach unten zu
	 * schieben. Unter dem Feld steht am iPhone die Tastatur, und eine
	 * Liste, die bei jedem Buchstaben springt, trifft man nicht.
	 */
	.feld {
		position: relative;
	}

	.eingabe {
		display: flex;
		gap: var(--raum-2);
		align-items: center;
		background: var(--flaeche);
		border-radius: var(--radius-gross);
		padding: var(--raum-1);
		padding-left: var(--raum-4);
		border: 0.5px solid var(--linie);
	}

	.eingabe input {
		flex: 1;
		min-width: 0;
		border: none;
		background: none;
		outline: none;
		min-height: var(--treffflaeche);
		font-size: var(--koerper);
		color: var(--text);
	}

	.eingabe.schlicht {
		padding: 0;
		border: none;
		border-radius: 0;
		background: none;
		box-shadow: none;
	}

	.eingabe.schlicht input {
		min-height: 52px;
		font-size: 1.6rem;
		font-weight: 600;
		letter-spacing: -0.01em;
		text-align: center;
	}

	.eingabe input::placeholder {
		color: var(--text-dritt);
	}

	.eingabe button {
		display: grid;
		place-items: center;
		width: var(--treffflaeche);
		height: var(--treffflaeche);
		border: none;
		border-radius: var(--radius-rund);
		background: var(--ruhend);
		color: var(--ruhend-inhalt);
		cursor: default;
		transition:
			background 0.18s ease,
			color 0.18s ease;
	}

	.eingabe button.bereit {
		background: var(--akzent);
		color: var(--text-auf-akzent);
		cursor: pointer;
	}

	.vorschlaege {
		position: absolute;
		top: calc(100% + var(--raum-1));
		left: 0;
		right: 0;
		z-index: 20;
		list-style: none;
		margin: 0;
		padding: var(--raum-1);
		background: var(--flaeche-hoch);
		border: 0.5px solid var(--linie);
		border-radius: var(--radius-gross);
		box-shadow: var(--schatten-schwebend);
	}

	/* Im Blatt stehen sie im Fluss: Schwebend schnitte das kleine Blatt sie ab. */
	.vorschlaege.schlicht {
		position: static;
		padding: 0;
		border: none;
		border-radius: 0;
		background: none;
		box-shadow: none;
	}

	.vorschlaege.schlicht .vorschlag {
		min-height: 52px;
		padding: 0;
		border-top: 0.5px solid var(--linie-stark);
		border-radius: 0;
		font-size: 1.2rem;
	}

	.vorschlag {
		display: flex;
		align-items: center;
		gap: var(--raum-2);
		width: 100%;
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-3);
		border: none;
		border-radius: var(--radius);
		background: none;
		color: var(--text);
		font-size: var(--koerper);
		text-align: left;
		cursor: pointer;
	}

	/* Für die Pfeiltasten am Mac; am iPhone führt der Finger. */
	.vorschlag.ausgewaehlt,
	.vorschlag:active {
		background: var(--akzent-leise);
	}

	.vorschlag .name {
		min-width: 0;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.vorschlag .menge {
		font-family: var(--schrift-menge);
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	.chip-plus {
		display: grid;
		place-items: center;
		width: 20px;
		height: 20px;
		border-radius: var(--radius-rund);
		background: var(--akzent-leise);
		color: var(--akzent);
		font-weight: 600;
		line-height: 1;
	}
</style>
