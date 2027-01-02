<script lang="ts">
	import { onMount, setContext, tick, untrack } from 'svelte';
	import { fade, fly } from 'svelte/transition';
	import { cubicOut, quintOut } from 'svelte/easing';
	import { page } from '$app/state';
	import { goto, preloadData, pushState } from '$app/navigation';
	import { neu_laden as seite_laden } from '#lib/netz';
	import { pfad as mit_basis } from '#lib/pfad';
	import {
		RAHMEN,
		UNTERMENUES,
		blatt_schliessen,
		blatt_tiefe,
		ist_einstellungen_daten,
		type EinstellungenDaten,
		type Rahmen
	} from '#lib/einstellungen';
	import Symbol from './Symbol.svelte';
	import EinstellungenInhalt from './EinstellungenInhalt.svelte';
	import Mitteilungen from '../../routes/einstellungen/mitteilungen/Inhalt.svelte';
	import Kalender from '../../routes/einstellungen/kalender/Inhalt.svelte';
	import Kurzbefehle from '../../routes/einstellungen/kurzbefehle/Inhalt.svelte';
	import Verbindungen from '../../routes/einstellungen/verbindungen/Inhalt.svelte';
	import Stationen from '../../routes/einstellungen/stationen/Inhalt.svelte';
	import Lagerorte from '../../routes/einstellungen/lagerorte/Inhalt.svelte';
	import Personen from '../../routes/einstellungen/personen/Inhalt.svelte';
	import Profil from '../../routes/einstellungen/profil/Inhalt.svelte';
	import Waagen from '../../routes/einstellungen/waagen/Inhalt.svelte';

	/**
	 * Die Einstellungen als Blatt, das vom Avatar aus herunterfährt
	 * (2026-12-04: „runterfahren, beim weiteren Druck auf
	 * den Avatar wieder verschwinden, wegschieben“).
	 *
	 * Offen ist es, solange `page.state.einstellungen` gesetzt ist
	 * (Seitenkopf.svelte legt den Eintrag mit pushState an). Schließen
	 * geht deshalb über den Verlauf: ein zweiter Tipp auf den Avatar,
	 * Hochschieben, ein Tipp auf den abgedunkelten Grund und Escape
	 * schließen das ganze Blatt (`blatt_schliessen`), die Zurück-Geste
	 * geht eine Ebene zurück.
	 *
	 * Untermenüs (Mitteilungen, Kalender-Abo, Kurzbefehle) gehen im Blatt
	 * auf, von rechts eingeschoben wie in iOS – je ein weiterer
	 * Verlaufseintrag. Ihr Inhalt ist derselbe wie auf ihren Seiten
	 * (`routes/einstellungen/…/Inhalt.svelte`); Formular-Antworten und
	 * frische Daten reicht der Rahmen durch (lib/einstellungen.ts).
	 *
	 * Der Avatar selbst bleibt über dem Blatt stehen (Seitenkopf hebt ihn
	 * an); das Blatt richtet Titel und Rand an ihm aus, so dass er zum Kopf
	 * des Blatts gehört.
	 *
	 * Nur am iPhone: Am iPad und Mac stehen die Einstellungen als Seite im
	 * Inhaltsbereich (2026-12-13).
	 */

	const offen = $derived(!!page.state.einstellungen);
	const unter = $derived.by(() => {
		const u = page.state.einstellungen_unter;
		return u && UNTERMENUES[u] ? u : null;
	});

	/** Zuletzt gezeigter Stand – das Blatt braucht ihn noch beim Wegfahren. */
	let daten = $state<EinstellungenDaten | null>(null);
	// eslint-disable-next-line @typescript-eslint/no-explicit-any
	let unter_daten = $state<Record<string, any>>({});
	let form = $state<Record<string, unknown> | null>(null);
	let laedt = $state(false);

	/** Daten einer Ebene holen: "/einstellungen" oder ein Untermenü. */
	async function laden(pfad: string): Promise<boolean> {
		const r = await preloadData(mit_basis(pfad)).catch(() => null);
		// Eine Fehlerseite ist auch „geladen“. Sie gehört nicht ins Blatt.
		if (r?.type !== 'loaded' || r.status >= 400) return false;
		if (pfad === '/einstellungen') {
			if (ist_einstellungen_daten(r.data)) {
				daten = {
					push: r.data.push,
					mitteilungen: r.data.mitteilungen,
					abo: r.data.abo,
					schluessel: r.data.schluessel,
					stationen: r.data.stationen,
					lagerorte: r.data.lagerorte,
					personen: r.data.personen,
					waagen: r.data.waagen,
					verbindungen: r.data.verbindungen,
					anmeldung: r.data.anmeldung,
					abmelden: r.data.abmelden
				};
			}
		} else {
			unter_daten[pfad] = r.data;
		}
		return true;
	}

	async function oeffnen(pfad: string) {
		if (laedt || !UNTERMENUES[pfad]) return;
		laedt = true;
		const von = unter;
		try {
			const da = await laden(pfad);
			// Inzwischen zugemacht oder woanders: Dann kommt nichts mehr nach.
			if (!offen || unter !== von) return;
			if (!da) {
				// Als Seite: Dort steht, was nicht geht, und ohne Netz bleibt alles, wie es ist (lib/seitenwechsel.ts).
				await goto(mit_basis(pfad));
				return;
			}
			pushState('', {
				...page.state,
				einstellungen_unter: pfad,
				einstellungen_tiefe: blatt_tiefe() + 1,
				einstellungen_zurueck: unter ? UNTERMENUES[unter] : 'Einstellungen'
			});
		} finally {
			laedt = false;
		}
	}

	const rahmen: Rahmen = {
		get form() {
			return form;
		},
		set form(wert) {
			form = wert;
		},
		neu_laden: async () => {
			// Erst alles (Avatar, Akzent, Zahl am Symbol, die Seite darunter),
			// dann die Ebene im Blatt. Beide verwerfen den Vorab-Ladespeicher,
			// sonst käme der alte Stand zurück.
			await seite_laden();
			await laden(unter ?? '/einstellungen');
		},
		oeffnen: (pfad) => void oeffnen(pfad)
	};
	setContext(RAHMEN, rahmen);

	/* Vor oder zurück? Danach richtet sich, von welcher Seite eingeschoben wird. */
	let vorige_tiefe = 1;
	const vorwaerts = $derived.by(() => {
		const t = page.state.einstellungen_tiefe ?? 1;
		const v = t >= vorige_tiefe;
		vorige_tiefe = t;
		return v;
	});

	/* Jede Ebene beginnt oben, ohne alte Antwort; fehlende Daten nachholen. */
	$effect(() => {
		const u = unter;
		if (!offen) return;
		untrack(() => {
			form = null;
			inhalt?.scrollTo(0, 0);
			// Zurück auf der ersten Ebene: Werte können sich im Untermenü geändert haben.
			void laden(u ?? '/einstellungen');
		});
	});

	let blatt: HTMLDivElement | undefined = $state();
	let inhalt: HTMLDivElement | undefined = $state();

	/** Wie tief der Avatar steht: daran richtet sich der Kopf aus. */
	let anker_oben = $state(16);

	let ruhig = $state(false);
	onMount(() => {
		ruhig = matchMedia('(prefers-reduced-motion: reduce)').matches;
	});

	$effect(() => {
		if (!offen) return;
		untrack(() => {
			daten = page.state.einstellungen ?? daten;
			zug = 0;
			const a = document.querySelector('[data-avatar]')?.getBoundingClientRect();
			if (a) anker_oben = Math.max(8, a.top - 4);
		});

		// Die Seite darunter steht still, solange das Blatt offen ist. Eine
		// eigene Klasse: Aktionsblätter im Blatt nehmen `blatt-offen` beim
		// Schließen wieder weg.
		document.documentElement.classList.add('einstellungen-offen');
		void tick().then(() => blatt?.focus({ preventScroll: true }));

		return () => {
			document.documentElement.classList.remove('einstellungen-offen');
			// Der Fokus kehrt zum Avatar zurück, wie bei den Blättern aus
			// Formblatt.svelte – nicht auf `body` (styr-intern #42).
			document.querySelector<HTMLElement>('[data-avatar]')?.focus({ preventScroll: true });
		};
	});

	/**
	 * Tab bleibt im Blatt (styr-intern #42). Das Blatt ist kein `<dialog>`
	 * (es fährt aus dem Avatar heraus und hat eigene Seiten), deshalb
	 * hält es den Fokus selbst: vom letzten Element zum ersten und
	 * umgekehrt, und aus dem Hintergrund zurück ins Blatt.
	 */
	const FOKUSSIERBAR =
		'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
	function fokus_halten(e: KeyboardEvent) {
		if (!blatt) return;
		const ziele = [...blatt.querySelectorAll<HTMLElement>(FOKUSSIERBAR)].filter((el) => el.getClientRects().length > 0);
		if (ziele.length === 0) return;
		const erstes = ziele[0];
		const letztes = ziele[ziele.length - 1];
		const aktiv = document.activeElement;
		if (!blatt.contains(aktiv)) {
			e.preventDefault();
			(e.shiftKey ? letztes : erstes).focus();
		} else if (e.shiftKey && (aktiv === erstes || aktiv === blatt)) {
			e.preventDefault();
			letztes.focus();
		} else if (!e.shiftKey && aktiv === letztes) {
			e.preventDefault();
			erstes.focus();
		}
	}

	const schliessen = blatt_schliessen;

	/** Liegt gerade ein Dialog darüber (Aktionsblatt, Eingabedialog)? Dann gehört Escape und Wischen ihm. */
	const dialog_offen = () => !!document.querySelector('dialog[open]');

	function taste(e: KeyboardEvent) {
		// Schon erledigt: Escape schloss gerade einen Dialog darüber.
		if (!offen || e.defaultPrevented || dialog_offen()) return;
		if (e.key === 'Escape') {
			e.preventDefault();
			schliessen();
		} else if (e.key === 'Tab') fokus_halten(e);
	}

	/* --- Hochschieben zum Schließen ------------------------------------- */

	/** Versatz in px: negativ = nach oben geschoben. */
	let zug = $state(0);
	let zieht = $state(false);
	let start_y = 0;
	let verlauf_y: { y: number; t: number }[] = [];

	function zug_start(y: number) {
		zieht = true;
		start_y = y;
		verlauf_y = [{ y, t: performance.now() }];
	}

	function zug_weiter(y: number) {
		const d = y - start_y;
		// Nach unten nur ein Stück, mit Widerstand: Das Blatt ist schon ganz offen.
		zug = d < 0 ? d : Math.min(40, d * 0.25);
		verlauf_y.push({ y, t: performance.now() });
		if (verlauf_y.length > 5) verlauf_y.shift();
	}

	/** Das System hat den Finger übernommen, etwa für die Mitteilungen: kein Loslassen, das Blatt bleibt. */
	function zug_abbruch() {
		zieht = false;
		zug = 0;
	}

	function zug_ende() {
		if (!zieht) return;
		zieht = false;
		const a = verlauf_y[0];
		const b = verlauf_y[verlauf_y.length - 1];
		const tempo = a && b && b.t > a.t ? (b.y - a.y) / (b.t - a.t) : 0; // px/ms
		const hoehe = blatt?.offsetHeight ?? 400;
		if (zug < -Math.min(120, hoehe * 0.25) || (zug < -16 && tempo < -0.5)) {
			schliessen();
		} else {
			zug = 0;
		}
	}

	// Am Kopf und am Griff: Zeiger (Finger und Maus), das Blatt folgt sofort.
	function zeiger_runter(e: PointerEvent) {
		if (e.button !== 0) return;
		if ((e.target as HTMLElement).closest('button, a, input, select, textarea')) return;
		(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
		zug_start(e.clientY);
	}
	function zeiger_weiter(e: PointerEvent) {
		if (zieht) zug_weiter(e.clientY);
	}

	/*
	 * Im Inhalt: Finger, die nach oben wischen, wenn nichts mehr zu
	 * scrollen ist – dann schiebt das Wischen das Blatt weg statt ins
	 * Leere zu scrollen. Ein Tipp bleibt ein Tipp (erst ab 8 px Weg).
	 */
	function inhalt_wischen(knoten: HTMLDivElement) {
		let y0: number | null = null;
		let am_ende = false;
		const start = (e: TouchEvent) => {
			if (e.touches.length !== 1 || (e.target as Element).closest('dialog')) return;
			y0 = e.touches[0].clientY;
			am_ende = knoten.scrollTop + knoten.clientHeight >= knoten.scrollHeight - 1;
		};
		const weiter = (e: TouchEvent) => {
			if (y0 === null) return;
			const y = e.touches[0].clientY;
			if (!zieht) {
				if (am_ende && y - y0 < -8) zug_start(y0);
				else return;
			}
			e.preventDefault();
			zug_weiter(Math.min(y, start_y));
		};
		const ende = () => {
			y0 = null;
			zug_ende();
		};
		const abbruch = () => {
			y0 = null;
			if (zieht) zug_abbruch();
		};
		knoten.addEventListener('touchstart', start, { passive: true });
		knoten.addEventListener('touchmove', weiter, { passive: false });
		knoten.addEventListener('touchend', ende);
		knoten.addEventListener('touchcancel', abbruch);
		return {
			destroy() {
				knoten.removeEventListener('touchstart', start);
				knoten.removeEventListener('touchmove', weiter);
				knoten.removeEventListener('touchend', ende);
				knoten.removeEventListener('touchcancel', abbruch);
			}
		};
	}

	/* --- Herunter- und Hochfahren ---------------------------------------- */

	function fahren(knoten: HTMLElement, { rein }: { rein: boolean }) {
		if (ruhig) return { duration: 180, css: (t: number) => `opacity: ${t}` };
		const weg = knoten.offsetHeight + 40;
		const von = rein ? 0 : zug; // weggeschoben: dort weiter, wo der Finger losließ
		return {
			duration: rein ? 420 : von < 0 ? 220 : 280,
			easing: rein ? quintOut : von < 0 ? (t: number) => t : cubicOut,
			css: (t: number) => `transform: translateY(${von * t - (1 - t) * weg}px)`
		};
	}

	const grund_deckt = $derived(zug < 0 && blatt ? Math.max(0, 1 + zug / blatt.offsetHeight) : 1);
</script>

<svelte:window onkeydown={taste} />

{#if offen && daten}
	<!-- Der Grund ist nur eine Abkürzung: Avatar, Escape und Zurück tun dasselbe. -->
	<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
	<div class="grund" transition:fade={{ duration: 260 }} style:opacity={grund_deckt} onclick={schliessen}></div>

	<div
		class="blatt"
		class:zieht
		role="dialog"
		aria-modal="true"
		aria-labelledby="einstellungen-blatt-titel"
		tabindex="-1"
		bind:this={blatt}
		in:fahren={{ rein: true }}
		out:fahren={{ rein: false }}
		style:--anker-oben="{anker_oben}px"
		style:transform={zug ? `translateY(${zug}px)` : undefined}
	>
		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<header
			class="kopf"
			onpointerdown={zeiger_runter}
			onpointermove={zeiger_weiter}
			onpointerup={zug_ende}
			onpointercancel={zug_abbruch}
		>
			{#if unter}
				<button
					type="button"
					class="zurueck"
					aria-label="Zurück zu {page.state.einstellungen_zurueck ?? 'Einstellungen'}"
					title={page.state.einstellungen_zurueck ?? 'Einstellungen'}
					onclick={() => history.back()}
				>
					<span class="winkel"><Symbol name="winkel-links" groesse="1.4em" /></span>
					<span class="wohin" aria-hidden="true">{page.state.einstellungen_zurueck ?? 'Einstellungen'}</span>
				</button>
			{:else}
				<h2 id="einstellungen-blatt-titel">Einstellungen</h2>
			{/if}
		</header>

		<div class="inhalt" bind:this={inhalt} use:inhalt_wischen>
			{#key unter ?? ''}
				<div
					class="ebene"
					in:fly={{ x: ruhig ? 0 : vorwaerts ? 48 : -48, opacity: 0, duration: ruhig ? 150 : 260, easing: cubicOut }}
				>
					{#if unter}
						<h2 class="untertitel" id="einstellungen-blatt-titel">{UNTERMENUES[unter]}</h2>
						{#if !unter_daten[unter]}
							<p class="laedt" aria-live="polite">Einen Moment …</p>
						{:else if unter === '/einstellungen/mitteilungen'}
							<Mitteilungen data={unter_daten[unter]} />
						{:else if unter === '/einstellungen/kalender'}
							<Kalender data={unter_daten[unter]} />
						{:else if unter === '/einstellungen/verbindungen'}
							<!-- eslint-disable-next-line @typescript-eslint/no-explicit-any -->
							<Verbindungen data={unter_daten[unter]} form={form as any} />
						{:else if unter === '/einstellungen/lagerorte'}
							<!-- eslint-disable-next-line @typescript-eslint/no-explicit-any -->
							<Lagerorte data={unter_daten[unter]} form={form as any} />
						{:else if unter === '/einstellungen/stationen'}
							<!-- eslint-disable-next-line @typescript-eslint/no-explicit-any -->
							<Stationen data={unter_daten[unter]} form={form as any} />
						{:else if unter === '/einstellungen/personen'}
							<!-- eslint-disable-next-line @typescript-eslint/no-explicit-any -->
							<Personen data={unter_daten[unter]} form={form as any} />
						{:else if unter === '/einstellungen/profil'}
							<!-- eslint-disable-next-line @typescript-eslint/no-explicit-any -->
							<Profil data={unter_daten[unter]} form={form as any} />
						{:else if unter === '/einstellungen/waagen'}
							<!-- eslint-disable-next-line @typescript-eslint/no-explicit-any -->
							<Waagen data={unter_daten[unter]} form={form as any} />
						{:else}
							<!-- eslint-disable-next-line @typescript-eslint/no-explicit-any -->
							<Kurzbefehle data={unter_daten[unter]} form={form as any} />
						{/if}
					{:else}
						<EinstellungenInhalt {daten} kompakt />
					{/if}
				</div>
			{/key}
		</div>

		<!-- svelte-ignore a11y_no_static_element_interactions -->
		<div
			class="griffzone"
			onpointerdown={zeiger_runter}
			onpointermove={zeiger_weiter}
			onpointerup={zug_ende}
			onpointercancel={zug_abbruch}
		>
			<span class="griff" aria-hidden="true"></span>
		</div>
	</div>
{/if}

<style>
	.grund {
		position: fixed;
		inset: 0;
		z-index: 30;
		background: rgb(0 0 0 / 0.35);
		-webkit-tap-highlight-color: transparent;
	}

	.blatt {
		position: fixed;
		z-index: 31;
		top: 0;
		left: 0;
		right: 0;
		max-height: calc(100dvh - 64px);
		display: flex;
		flex-direction: column;
		background: var(--flaeche-tief);
		border-radius: 0 0 var(--radius-gross) var(--radius-gross);
		box-shadow: var(--schatten-schwebend);
		color: var(--text);
		outline: none;
		padding-left: max(var(--seitenrand), env(safe-area-inset-left));
		padding-right: max(var(--seitenrand), env(safe-area-inset-right));
	}

	/* Zieht man nach unten, darf oben keine Lücke aufgehen. */
	.blatt::before {
		content: '';
		position: absolute;
		left: 0;
		right: 0;
		bottom: 100%;
		height: 100px;
		background: var(--flaeche-tief);
	}

	@media (prefers-reduced-motion: no-preference) {
		.blatt:not(.zieht) {
			transition: transform 0.3s cubic-bezier(0.2, 0.9, 0.3, 1);
		}
	}

	/* Titel auf der Höhe des Avatars, rechts Platz für ihn – er steht
	   über dem Blatt und schließt es (Seitenkopf.svelte). */
	.kopf {
		flex: 0 0 auto;
		display: flex;
		align-items: flex-start;
		padding-top: var(--anker-oben);
		padding-right: calc(var(--treffflaeche) + var(--raum-4));
		padding-bottom: var(--raum-4);
		touch-action: none;
		user-select: none;
		-webkit-user-select: none;
	}

	.kopf > * {
		min-height: 40px;
	}

	h2,
	.untertitel {
		font-size: var(--gross-titel);
		font-weight: 700;
		letter-spacing: -0.02em;
		line-height: 1.1;
	}

	.untertitel {
		margin-bottom: var(--raum-4);
	}

	/* „‹ Einstellungen“ als Text im Akzent, wie ZurueckLeiste.svelte. */
	.zurueck {
		display: flex;
		align-items: center;
		gap: 2px;
		min-width: 0;
		min-height: var(--treffflaeche);
		margin-left: -8px;
		padding: 0;
		border: none;
		border-radius: var(--radius-klein);
		background: none;
		color: var(--akzent);
		font: inherit;
		font-size: var(--koerper);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.zurueck:active {
		opacity: 0.6;
	}

	.winkel {
		display: inline-flex;
	}

	.wohin {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.laedt {
		color: var(--text-zweit);
		padding: var(--raum-4);
		text-align: center;
	}

	.inhalt {
		flex: 1 1 auto;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		-webkit-overflow-scrolling: touch;
	}

	.griffzone {
		flex: 0 0 auto;
		display: grid;
		place-items: center;
		height: 28px;
		cursor: grab;
		touch-action: none;
	}

	.griff {
		width: 36px;
		height: 5px;
		border-radius: var(--radius-rund);
		background: var(--linie-stark);
	}

	/* Schmal endet das Blatt über der Tab-Kapsel statt mitten durch sie
	   (2026-12-10). Was nicht passt, läuft unten weich aus – wie der
	   Randeffekt der Leisten – und lässt sich scrollen. */
	@media (width < 768px), (height < 500px) {
		.blatt {
			max-height: calc(100dvh - var(--kapsel-unten) - var(--kapsel-hoehe) - var(--raum-2));
		}
	}

	.inhalt {
		padding-bottom: var(--raum-4);
		-webkit-mask-image: linear-gradient(to bottom, #000 calc(100% - var(--raum-4)), transparent);
		mask-image: linear-gradient(to bottom, #000 calc(100% - var(--raum-4)), transparent);
	}

	/* Geöffnet wird das Blatt nur am iPhone; ab 768 × 500 px führt das Profil in
	   der Seitenleiste auf die Seite /einstellungen (2026-12-13). Dreht man
	   das iPhone bei offenem Blatt quer, bleibt es stehen, nur schmaler. */
	@media (min-width: 768px) {
		.blatt {
			max-width: 480px;
			margin-inline: auto;
		}
	}

	/* Dunkel liegt die Seite auf Schwarz; das Blatt muss eine Stufe höher
	   liegen, sonst verschwimmt es mit ihr (wie Blätter in iOS: Blatt
	   „elevated“, Karten darin noch eine Stufe heller). Die Werte stammen
	   aus app.css; eine Eigenschaft kann nicht auf sich selbst verweisen. */
	@media (prefers-color-scheme: dark) {
		.blatt {
			--flaeche-tief: #1c1c1e;
			--flaeche: #2c2c2e;
			--flaeche-hoch: #3a3a3c;
			--flaeche-gedrueckt: #48484a;
			--linie: #48484a;
		}
		.grund {
			background: rgb(0 0 0 / 0.6);
		}
	}

	@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
		.grund {
			background: rgb(0 0 0 / 0.5);
		}
	}
</style>
