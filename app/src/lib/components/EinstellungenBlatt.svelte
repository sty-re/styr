<script lang="ts">
	import { statusmeldung } from '#lib/statusmeldung';
	import { setContext, tick, untrack } from 'svelte';
	import { blattzug } from '#lib/blattzug';
	import { BLATT, HINAUS } from '#lib/dialog';
	import { blenden, Lauf, ruhig } from '#lib/lauf';
	import { zuletzt } from '#lib/zuletzt.svelte';
	import { page } from '$app/state';
	import { goto, onNavigate, preloadData, pushState } from '$app/navigation';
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
	// Styr hat mehrere Ebenen im Blatt. Die letzte bleibt sichtbar, bis es ganz oben ist.
	const ebene = zuletzt(() => offen ? page.state : null);
	const unter = $derived.by(() => {
		const u = ebene.wert?.einstellungen_unter;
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

	let huelle: HTMLDivElement | undefined = $state();
	let grund: HTMLDivElement | undefined = $state();
	const sichtbar = $derived(offen && daten !== null);

	$effect(() => {
		if (!offen) return;
		untrack(() => {
			daten = page.state.einstellungen ?? daten;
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
		const ziele = [...blatt.querySelectorAll<HTMLElement>(FOKUSSIERBAR)].filter((el) => !el.closest('[inert]') && el.getClientRects().length > 0);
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

	/** Innerhalb des Blatts laufen dieselben Seitenbewegungen wie in der App (app.css). */
	function wechseln(knoten: HTMLElement, _: unknown, { direction }: { direction: 'in' | 'out' | 'both' }) {
		if (ruhig()) return { duration: 0 };
		const hinein = direction === 'in';
		knoten.inert = !hinein;
		knoten.style.animationName = hinein
			? vorwaerts ? 'seite-kommt' : 'seite-kehrt-wieder'
			: vorwaerts ? 'seite-weicht' : 'seite-geht';
		knoten.style.zIndex = hinein === vorwaerts ? '1' : '0';
		return { duration: 380 };
	}

	/* --- Herunter- und Hochfahren ---------------------------------------- */

	/** Im Baum: von den ersten Daten, bis es ganz hinausgefahren ist. */
	let da = $state(false);
	let geht = false;
	let draussen = false;
	/** So hoch muss es, bis es samt Schatten draußen ist. */
	let weit = 400;
	const messen = () => (weit = (blatt?.offsetHeight ?? 360) + 40);

	const lauf = new Lauf(() => [
		{ knoten: blatt, bild: (l) => ({ translate: `0 ${l}px` }) },
		{ knoten: grund, bild: (l) => ({ opacity: String(Math.min(1, Math.max(0, 1 + l / weit))) }) }
	]);

	/** Kommt oder geht das Blatt mit der Seite, fährt es nicht selbst: Dann schiebt sie schon, oder Safari hat es beim Zurückwischen längst gezeigt. */
	let mit_der_seite = false;
	onNavigate(() => {
		mit_der_seite = true;
		return () => (mit_der_seite = false);
	});

	$effect(() => {
		if (sichtbar) untrack(() => void kommen(mit_der_seite));
		else untrack(() => void gehen(mit_der_seite));
	});

	async function kommen(gleich = false) {
		const neu = !da;
		da = true;
		geht = draussen = false;
		if (neu) await tick();
		if (!blatt || !sichtbar) return;
		blatt.inert = false;
		if (neu) lauf.setzen(gleich || ruhig() ? 0 : -messen());
		void lauf.fahren(0, { feder: BLATT, neu });
		if (ruhig() && !gleich) void blenden([blatt, grund], true, 200);
	}

	/** Hinaus. Falsch, wenn es unterwegs gegriffen oder wieder geöffnet wurde. */
	async function raus(tempo?: number): Promise<boolean> {
		if (draussen) return true;
		geht = true;
		if (blatt) blatt.inert = true;
		const jetzt = lauf.halt();
		messen();
		if (ruhig()) await blenden([blatt, grund], false, 180);
		else if (!(await lauf.fahren(-weit * 1.15, { feder: HINAUS, tempo: tempo ?? jetzt.tempo, ende: -weit }))) return false;
		draussen = geht;
		return geht;
	}

	async function gehen(gleich = false) {
		if (gleich) lauf.halt();
		if (!da || (!gleich && !(await raus())) || sichtbar) return;
		da = geht = draussen = false;
	}

	function zurueck(tempo: number) {
		geht = false;
		if (blatt) blatt.inert = false;
		void lauf.fahren(0, { feder: BLATT, tempo });
	}

	/** Erst hinaus, dann den Eintrag im Verlauf zurück: Bis dahin lässt es sich greifen und zurückholen. */
	async function hinausziehen(tempo: number) {
		if (!(await raus(tempo))) return;
		blatt_schliessen();
		// Kommt der Verlauf nicht zurück, stünde die Seite sonst still, und niemand sähe, warum.
		setTimeout(() => offen && draussen && void kommen(), 1200);
	}

	$effect(() => {
		if (!huelle || !blatt || !inhalt) return;
		return blattzug({
			// Unterwegs hinaus ist das Blatt inert, und der Finger landet auf dem Grund.
			knoten: huelle,
			blatt,
			inhalt,
			lauf,
			zu: -1,
			// So weit reicht der Streifen über dem Blatt.
			platz: () => 90,
			weit: messen,
			zaeh: () => false,
			offen: () => offen,
			hinausziehen: (tempo) => void hinausziehen(tempo),
			zurueck,
			weiter_hinaus: () => void gehen()
		});
	});
</script>

<svelte:window onkeydown={taste} />

{#if da && daten}
	<div class="huelle" bind:this={huelle}>
		<!-- Der Grund ist nur eine Abkürzung: Avatar, Escape und Zurück tun dasselbe. -->
		<!-- svelte-ignore a11y_click_events_have_key_events, a11y_no_static_element_interactions -->
		<div class="grund" bind:this={grund} onclick={schliessen}></div>

		<div
			class="blatt"
			role="dialog"
			aria-modal="true"
			aria-label={unter ? UNTERMENUES[unter] : 'Einstellungen'}
			tabindex="-1"
			bind:this={blatt}
			style:--anker-oben="{anker_oben}px"
		>
			<header class="kopf">
				{#if unter}
					<button
						type="button"
						class="zurueck"
						aria-label="Zurück zu {ebene.wert?.einstellungen_zurueck ?? 'Einstellungen'}"
						title={ebene.wert?.einstellungen_zurueck ?? 'Einstellungen'}
						onclick={() => history.back()}
					>
						<span class="winkel"><Symbol name="winkel-links" groesse="1.4em" /></span>
						<span class="wohin" aria-hidden="true">{ebene.wert?.einstellungen_zurueck ?? 'Einstellungen'}</span>
					</button>
				{:else}
					<h2>Einstellungen</h2>
				{/if}
			</header>

			<div class="inhalt" bind:this={inhalt}>
				{#key unter ?? ''}
					<div class="ebene" in:wechseln out:wechseln>
						{#if unter}
							<h2 class="untertitel">{UNTERMENUES[unter]}</h2>
							{#if !unter_daten[unter]}
								<p class="laedt" use:statusmeldung={'aenderung'}>Einen Moment …</p>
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

			<div class="griffzone">
				<span class="griff" aria-hidden="true"></span>
			</div>
		</div>
	</div>
{/if}

<style>
	.huelle {
		display: contents;
	}

	.ebene {
		position: relative;
		background: var(--flaeche-tief);
	}

	.ebene:global([inert]) {
		position: absolute;
		inset: 0 0 auto;
	}

	.grund {
		position: fixed;
		inset: 0;
		z-index: 30;
		touch-action: pinch-zoom;
		will-change: opacity;
		background: rgb(0 0 0 / 0.35);
		-webkit-tap-highlight-color: transparent;
	}

	.blatt {
		position: fixed;
		z-index: 31;
		will-change: transform;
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

	.blatt:global(.kommt) > .inhalt {
		overflow-y: hidden;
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
		touch-action: pinch-zoom;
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
		position: relative;
		overflow-x: hidden;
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
		touch-action: pinch-zoom;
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
