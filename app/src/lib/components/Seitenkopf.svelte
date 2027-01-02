<script lang="ts">
	import Verbindung from './Verbindung.svelte';
	import { page } from '$app/state';
	import { goto, preloadData, pushState } from '$app/navigation';
	import { blatt_schliessen, ist_einstellungen_daten } from '#lib/einstellungen';
	import { ohne_basis, pfad } from '#lib/pfad';
	import { onMount } from 'svelte';
	import { titelzustand } from '#lib/titel.svelte';
	import Plakette from './Plakette.svelte';
	import type { Snippet } from 'svelte';

	/**
	 * Grosser Titel wie in den Systemprogrammen, daneben die Plakette des
	 * angemeldeten Benutzers.
	 *
	 * Die Plakette ist am iPhone der einzige Weg zu Profil und Abmelden (ab
	 * 768 × 500 px steht das Profil in der Seitenleiste, 2026-12-13) – eine
	 * Tab-Leiste navigiert, sie handelt nicht (tab-bars.md), und ein
	 * fuenfter Tab nur fuer Einstellungen waere Verschwendung.
	 */
	let {
		titel,
		titel_breit,
		unterzeile,
		aktion
	}: {
		titel: string;
		/** Anderer Titel ab 1100 × 500 px, ohne Unterzeile: Dort steht `titel`
		    samt Zahl schon in der Rezeptspalte daneben (2026-12-13). */
		titel_breit?: string;
		unterzeile?: string;
		/** Knöpfe links neben dem Avatar, etwa das „+“ der Rezepte (2026-12-06). */
		aktion?: Snippet;
	} = $props();

	/* Auf Unterseiten (mit ZurueckLeiste) keine Plakette – sie gehört zu
	   den fünf Bereichen, wie in der Torterei. */
	const benutzer = $derived(titelzustand.hat_leiste ? null : page.data.benutzer);

	/*
	 * Schmale Leiste beim Scrollen (2026-12-05, lib/titel.svelte.ts):
	 * Sobald der große Titel unter der Leiste verschwunden ist, steht er
	 * klein und mittig darin, hinter einem unscharfen Grund.
	 */
	let ueberschrift: HTMLElement | undefined = $state();
	$effect(() => {
		titelzustand.titel = titel;
	});
	onMount(() => {
		let rahmen = 0;
		const messen = () => {
			rahmen = 0;
			const leiste = document.querySelector<HTMLElement>('[data-titelleiste]');
			const hoehe = leiste?.offsetHeight ?? 44;
			const unten = ueberschrift?.getBoundingClientRect().bottom ?? 0;
			// Unterseiten: Die ZurueckLeiste steht über dem Titel, er ist
			// weg, sobald er unter ihr verschwindet. Bereiche: Die Leiste
			// liegt über dem Titel und ist im Ruhezustand durchsichtig. Am
			// iPhone mit Dynamic Island (sicherer Bereich 59 px) steht der
			// große Titel dabei schon in ihren 44 px. Gemessen wird deshalb
			// gegen die Statusleiste: Erst wenn der Titel ganz darunter
			// verschwunden ist, kommt der kleine (Aufnahme vom 2026-12-05:
			// vorher war am Gerät nie ein großer Titel zu sehen).
			const grenze = titelzustand.hat_leiste ? hoehe : Math.max(hoehe - 44, 0);
			titelzustand.kompakt = unten <= grenze + 2;
			titelzustand.gescrollt = window.scrollY > 1;
		};
		const pruefen = () => {
			if (!rahmen) rahmen = requestAnimationFrame(messen);
		};
		messen();
		window.addEventListener('scroll', pruefen, { passive: true });
		window.addEventListener('resize', pruefen);
		return () => {
			window.removeEventListener('scroll', pruefen);
			window.removeEventListener('resize', pruefen);
			cancelAnimationFrame(rahmen);
			titelzustand.kompakt = false;
			titelzustand.gescrollt = false;
		};
	});

	/*
	 * Seit 2026-12-04 fahren die Einstellungen als Blatt herunter
	 * (EinstellungenBlatt.svelte im Layout). Der Avatar öffnet es, und
	 * solange es offen ist, steht er darüber und schließt es wieder.
	 * Ohne JavaScript bleibt er ein Link auf /einstellungen.
	 */
	const blatt_offen = $derived(!!page.state.einstellungen);
	let oeffnet = false;

	async function avatar_tippen(e: MouseEvent) {
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
		// Auf den Einstellungsseiten selbst bleibt er ein Link.
		if (ohne_basis(page.url.pathname).startsWith('/einstellungen')) return;
		e.preventDefault();
		if (blatt_offen) {
			blatt_schliessen();
			return;
		}
		if (oeffnet) return;
		oeffnet = true;
		try {
			const r = await preloadData(pfad('/einstellungen'));
			if (r.type === 'loaded' && ist_einstellungen_daten(r.data)) {
				const { push, mitteilungen, abo, schluessel, stationen, waagen, lagerorte, personen, verbindungen, anmeldung, abmelden } = r.data;
				pushState('', {
					einstellungen: { push, mitteilungen, abo, schluessel, stationen, waagen, lagerorte, personen, verbindungen, anmeldung, abmelden },
					einstellungen_tiefe: 1
				});
			} else {
				await goto(pfad('/einstellungen'));
			}
		} catch {
			// Kein Netz: goto zeigt den Hinweis (Layout, beforeNavigate).
			await goto(pfad('/einstellungen'));
		} finally {
			oeffnet = false;
		}
	}
</script>

{#snippet text_je_breite()}{#if titel_breit}<span class="nur-schmal">{titel}</span><span class="nur-breit">{titel_breit}</span>{:else}{titel}{/if}{/snippet}

{#if !titelzustand.hat_leiste}
	<!-- Nur fürs Auge; vorgelesen wird der große Titel. -->
	<div
		class="titelleiste"
		class:sichtbar={titelzustand.kompakt}
		class:gescrollt={titelzustand.gescrollt}
		data-titelleiste
		aria-hidden="true"
	>
		<span class="leisten-grund"></span>
		<span class="klein">{@render text_je_breite()}</span>
	</div>
{/if}

<header>
	<div class="text">
		<h1 bind:this={ueberschrift}>{@render text_je_breite()}</h1>
		{#if unterzeile}
			<p class="unterzeile" class:nur-schmal={titel_breit}>{unterzeile}</p>
		{/if}
		<Verbindung />
	</div>

	{#if aktion || benutzer}
	<div class="rechts">
	{#if aktion}{@render aktion()}{/if}
	{#if benutzer}
		<a
			class="plakette"
			class:ueber_blatt={blatt_offen}
			href={pfad('/einstellungen')}
			data-avatar
			aria-label={blatt_offen
				? 'Einstellungen schließen'
				: `Angemeldet als ${benutzer.anzeigename}. Einstellungen`}
			aria-expanded={blatt_offen}
			onclick={avatar_tippen}
		>
			<Plakette
					anzeigename={benutzer.anzeigename}
					bildUrl={benutzer.bildUrl}
					farbe={benutzer.farbe}
				/>
		</a>
	{/if}
	</div>
	{/if}
</header>

<style>
	/*
	 * Klebt oben und nimmt keinen Platz weg: Sie beginnt am oberen Rand
	 * der Seite (minus deren Innenabstand) und gibt die eigene Höhe mit
	 * dem unteren Rand wieder zurück. Ohne sichtbaren Zustand ist sie
	 * durchsichtig und lässt jeden Tipp durch.
	 */
	.titelleiste {
		--oben: var(--rand-oben);
		--hoehe: calc(env(safe-area-inset-top) + 44px);
		position: sticky;
		top: 0;
		z-index: 20;
		/* Leisten wachsen kaum mit, der Inhalt darunter schon. */
		font-size: clamp(17px, 1em - 2px, 20px);
		height: var(--hoehe);
		margin: calc(-1 * var(--oben)) 0 calc(var(--oben) - var(--hoehe));
		display: flex;
		align-items: flex-end;
		justify-content: center;
		pointer-events: none;
	}

	.titelleiste .leisten-grund {
		opacity: 0;
		transition: opacity 0.15s ease-out;
	}

	.klein {
		position: relative;
		max-width: 70%;
		line-height: 44px;
		font-size: var(--koerper);
		font-weight: 600;
		white-space: nowrap;
		overflow: hidden;
		text-overflow: ellipsis;
		opacity: 0;
		transform: translateY(4px);
		transition:
			opacity 0.15s ease-out,
			transform 0.15s ease-out;
	}

	.sichtbar .leisten-grund,
	.sichtbar .klein {
		opacity: 1;
		transform: none;
	}

	/* Gescrollt, aber der große Titel ist noch da: nur die Statusleiste
	   bekommt ihren unscharfen Grund (status-bars.md), ohne Linie. */
	.gescrollt:not(.sichtbar) .leisten-grund {
		opacity: 1;
		bottom: calc(44px - var(--rand-auslauf));
		box-shadow: none;
	}

	@media (prefers-reduced-motion: reduce) {
		.titelleiste .leisten-grund,
		.klein {
			transition: none;
		}
	}

	header {
		display: flex;
		align-items: flex-start;
		justify-content: space-between;
		gap: var(--raum-4);
		margin-bottom: var(--raum-4);
	}

	.text {
		min-width: 0;
	}

	h1 {
		font-size: var(--gross-titel);
		font-weight: 700;
		letter-spacing: -0.02em;
		line-height: 1.1;
		/* Erst bei der größten Schrift: „Einkaufsliste“ passt dort nicht neben das Profil. */
		overflow-wrap: anywhere;
		hyphens: auto;
	}

	.unterzeile {
		color: var(--text-zweit);
		font-size: var(--unterzeile);
		margin-top: var(--raum-1);
	}

	.nur-breit {
		display: none;
	}

	@media (min-width: 1100px) and (min-height: 500px) {
		.nur-schmal {
			display: none;
		}

		.nur-breit {
			display: inline;
		}
	}

	.rechts {
		font-size: min(1em, 24px);
		flex: 0 0 auto;
		display: flex;
		align-items: center;
		margin-top: 4px;
	}

	.plakette {
		flex: 0 0 auto;
		display: grid;
		place-items: center;
		/* accessibility.md: 44x44 pt. Der Kreis misst 36 px, die
		   Treffflaeche darum herum die vollen 44. */
		width: var(--treffflaeche);
		height: var(--treffflaeche);
		text-decoration: none;
		-webkit-tap-highlight-color: transparent;
	}

	/* Der Kreis selbst steckt in Plakette.svelte – hier bleibt nur die
	   Treffflaeche darum herum. */
	.plakette:active {
		opacity: 0.7;
	}

	/* iPad und Mac: Das Profil steht unten in der Seitenleiste
	   (routes/+layout.svelte) und führt auf die Seite /einstellungen. */
	@media (min-width: 768px) and (min-height: 500px) {
		.plakette {
			display: none;
		}
	}

	/* Über dem Einstellungsblatt und seinem Grund (z-index 30/31). */
	.ueber_blatt {
		position: relative;
		z-index: 32;
	}
</style>
