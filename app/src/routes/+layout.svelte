<script lang="ts">
	import '../app.css';
	import { flushSync, onMount, untrack } from 'svelte';
	import { afterNavigate, beforeNavigate, goto, onNavigate } from '$app/navigation';
	import { beim_aufwachen } from '#lib/aktualisieren';
	import { nach_tipp_sehen } from '#lib/angetippt';
	import { aufgesetzt, doppelklick, gehalten } from '#lib/doppelklick';
	import { nicht_oeffnen } from '#lib/fallen';
	import { blatt_zuerst, ueber_den_einstellungen, blaetter_zu } from '#lib/zurueck';
	import { zeile_halten, zeile_loslassen } from '#lib/zeile';
	import { bereich_getippt, tipp_weiterreichen, uebergang } from '#lib/uebergang';
	import { umschalter_taste } from '#lib/umschalter';
	import { steht_von_vorhin, verbindung, verbindung_beobachten, liste_merken_lassen } from '#lib/verbindung.svelte';
	import { navigating, page } from '$app/state';
	import { bereiche } from '#lib/navigation';
	import { cookie_pfad, ohne_basis, pfad } from '#lib/pfad';
	import { kapsel_gross, kapsel_rollen } from '#lib/kapsel';
	import { keine_verbindung } from '#lib/netz';
	import { nachlesen, seite_gewechselt } from '#lib/nachlesen';
	import { neue_fassung } from '#lib/neue_fassung';
	import { geht_los, seite_da, start_merken, wechsel_absichern } from '#lib/seitenwechsel';
	import { begleiten } from '#lib/still';
	import { antwortet } from '#lib/wecken';
	import { stand_zeit } from '#lib/stand_zeit';
	import { worker_anmelden } from '#lib/push';
	import { merken } from '#lib/verlauf.svelte';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import { nachholen } from '#lib/rezept_leitung';
	import Symbol from '#lib/components/Symbol.svelte';
	import Plakette from '#lib/components/Plakette.svelte';
	import Aktualisieren from '#lib/components/Aktualisieren.svelte';
	import Hinweis from '#lib/components/Hinweis.svelte';
	import EinstellungenBlatt from '#lib/components/EinstellungenBlatt.svelte';
	import Klopft from '#lib/components/Klopft.svelte';

	let { children } = $props();

	/*
	 * Beim ersten Laden setzt der Server `data-akzent` (hooks.server.ts).
	 * Wechselt die Farbe danach ohne Neuladen – in den Einstellungen –,
	 * zieht dieser Effekt das Attribut nach.
	 */
	$effect(() => {
		const akzent = page.data.benutzer?.akzent;
		if (akzent) document.documentElement.dataset.akzent = akzent;
	});

	const pfad_ohne = $derived(ohne_basis(page.url.pathname));
	const aktiv = $derived(
		bereiche.find((b) => pfad_ohne.startsWith(b.pfad))?.pfad ?? ''
	);
	/** Stelle des aktiven Bereichs, für die Linse hinter dem Tab. */
	const aktiv_stelle = $derived(bereiche.findIndex((b) => b.pfad === aktiv));

	/*
	 * Seitenleiste am iPad und Mac (2026-12-13, docs/oberflaeche-glas.md,
	 * „iPad und Mac: ohne Glas“): ab 768 × 500 px eine feste Spalte. Ab 1100 × 500 px
	 * steht sie offen mit Namen und lässt sich zur schmalen Leiste
	 * einklappen; das merkt sich das Gerät im Cookie, damit die Seite
	 * gleich richtig erscheint. Darunter (iPad hochkant) ist sie immer
	 * schmal. sidebars.md: „Consider letting people hide the sidebar“ und
	 * „Avoid hiding the sidebar by default“.
	 */
	let seitenleiste = $state<'auf' | 'zu'>(untrack(() => page.data.seitenleiste) === 'zu' ? 'zu' : 'auf');

	/** Nur ab dieser Breite gibt es etwas einzuklappen. */
	const breit = () => matchMedia('(min-width: 1100px) and (min-height: 500px)').matches;

	function seitenleiste_umschalten() {
		const neu = seitenleiste === 'auf' ? 'zu' : 'auf';
		const sicher = location.protocol === 'https:' ? '; secure' : '';
		document.cookie = `styr_seitenleiste=${neu}; path=${cookie_pfad('/')}; max-age=31536000; samesite=lax${sicher}`;
		const doc = document as Document & { startViewTransition?: (f: () => void) => unknown };
		if (!doc.startViewTransition || matchMedia('(prefers-reduced-motion: reduce)').matches) {
			seitenleiste = neu;
			return;
		}
		// Die Leiste trägt einen eigenen Namen (app.css) und wird beim
		// Umschalten sichtbar schmaler oder breiter.
		doc.startViewTransition(() => flushSync(() => (seitenleiste = neu)));
	}

	$effect(() => {
		if (page.data.benutzer && !station) return beim_aufwachen();
	});

	/* Nach dem Einspielen lädt der nächste Wechsel die neue Fassung (lib/neue_fassung.ts). */
	beforeNavigate((weg) => {
		if (blatt_zuerst(weg)) return;
		zeile_halten(weg);
		neue_fassung(weg, antwortet);
	});
	onMount(() => {
		window.addEventListener('popstate', ueber_den_einstellungen, true);
		return () => window.removeEventListener('popstate', ueber_den_einstellungen, true);
	});

	/*
	 * Ohne Netz, oder wenn Styr gerade neu startet, steht nach dem Tipp da,
	 * was dort zuletzt stand, oder Styr bleibt, wo es ist – statt in die
	 * Fehlerseite von Safari oder des Proxys zu laufen (lib/seitenwechsel.ts,
	 * 2026-12-27; der erste Schutz vom 2026-12-04 kannte nur „kein Netz“).
	 */
	onMount(() => {
		wechsel_absichern({
			erreichbar: antwortet,
			von_vorhin: (um) => {
				steht_von_vorhin(um);
				hinweis_zeigen({ text: `Keine Verbindung – Stand ${stand_zeit(um)}.` });
				void nachlesen();
			},
			geblieben: () => {
				keine_verbindung();
				// Was gerade nachlud, hat der Tipp abgebrochen.
				void nachlesen();
			}
		});
		return start_merken(begleiten());
	});
	$effect(() => {
		if (navigating.to) geht_los(navigating.to.url);
	});

	/*
	 * Den aktiven Tab nochmal tippen (2026-12-04, wie in iOS): aus einem
	 * Rezept zurück an den Anfang des Bereichs, am Anfang nach oben.
	 * tab-bars.md: Ein Tipp auf den aktiven Tab führt an die Wurzel.
	 */
	/* Schieben wie in iOS beim Wechsel einer Ebene (lib/uebergang.ts). */
	onNavigate(uebergang);

	afterNavigate((nav) => {
		zeile_loslassen(nav);
		const { from, to } = nav;
		if (to) merken(from?.url ?? null);
		seite_gewechselt();
		if (to) seite_da(to.url);
		if (to && ohne_basis(to.url.pathname) === '/liste') liste_merken_lassen();
		// Eine andere Seite beginnt mit großer Kapsel, auch wenn sie beim
		// Zurück an ihrer alten Stelle wieder aufgeht.
		if (from?.url.pathname !== to?.url.pathname) kapsel = kapsel_gross(window.scrollY);
	});

	/* Die Tab-Kapsel am iPhone schrumpft beim Runterscrollen und wächst
	   beim Hochscrollen (2026-12-14, Regel in lib/kapsel.ts). */
	let kapsel = $state.raw(kapsel_gross(0));
	/*
	 * Service Worker für Mitteilungen und den Offline-Weg. Unter Home
	 * Assistant Ingress nicht: HA liefert unter dem Ingress-Pfad keinen
	 * Service Worker aus, Mitteilungen brauchen dort den Direktzugriff.
	 */
	onMount(() => {
		if (!('serviceWorker' in navigator) || page.data.basis) return;
		// Geht es jetzt nicht, dann beim nächsten Öffnen.
		worker_anmelden().catch(() => undefined);
		// Aus einer Mitteilung, wenn der Service Worker dieses Fenster nicht selbst weiterschicken darf.
		const hin = (e: MessageEvent<{ art?: string; pfad?: string }>) => {
			if (e.data?.art === 'oeffnen' && e.data.pfad) void aus_mitteilung(e.data.pfad);
		};
		navigator.serviceWorker.addEventListener('message', hin);
		return () => navigator.serviceWorker.removeEventListener('message', hin);
	});

	/*
	 * Verschluckt iOS den Tipp auf eine Mitteilung, bietet Styr sie selbst
	 * an. Nur ob jemand angemeldet ist, nicht wer: Lädt die Seite nach, soll
	 * das Nachsehen nicht von vorn beginnen. Unter Ingress gibt es keine.
	 */
	async function aus_mitteilung(ziel: string) {
		if (await blaetter_zu()) await goto(ziel);
	}
	const mit_mitteilungen = $derived(Boolean(page.data.benutzer) && !page.data.basis);
	$effect(() => {
		if (mit_mitteilungen) return nach_tipp_sehen((ziel) => aus_mitteilung(pfad(ziel)));
	});

	onMount(() => {
		const rollen = () => {
			const seite = document.documentElement;
			kapsel = kapsel_rollen(kapsel, window.scrollY, seite.scrollHeight - window.innerHeight);
		};
		window.addEventListener('scroll', rollen, { passive: true });
		return () => window.removeEventListener('scroll', rollen);
	});

	/* Ein Rezept, das ohne Netz im Gerät blieb, geht hoch, auch wenn der Editor längst zu ist. */
	onMount(() => {
		const wer = page.data.benutzer?.id;
		if (!wer) return;
		const holen = () => void nachholen(wer, (text) => hinweis_zeigen({ text }, 5000));
		holen();
		window.addEventListener('online', holen);
		return () => window.removeEventListener('online', holen);
	});

	/*
	 * Die Zahl am App-Symbol zählte bis 2026-12-06 fällige Aufgaben und
	 * ist mit ihnen gegangen. Eine Zahl, die ein Gerät noch von früher
	 * trägt, nimmt Styr beim Öffnen weg. Badging gibt es am iPhone nur in
	 * der App vom Home-Bildschirm; anderswo fehlt die Funktion einfach.
	 */
	onMount(() => {
		const n = navigator as Navigator & { clearAppBadge?: () => Promise<void> };
		void n.clearAppBadge?.()?.catch(() => {});
	});

	/*
	 * Ein Tipp auf einen Tab führt immer an den Anfang des Bereichs, nie
	 * an die zuletzt offene Stelle darin (2026-12-04, Befund aus der
	 * Torterei vom 2026-11-29: Wer sich die Stelle merkt, landet über
	 * Umwege wieder irgendwo, wo er nicht hinwollte). Ein anderer Tab ist
	 * ein gewöhnlicher Link; der aktive Tab führt aus der Tiefe zurück
	 * zur Übersicht und auf der Übersicht nach oben.
	 */
	function tab_tippen(e: MouseEvent, ziel: string) {
		if (e.metaKey || e.ctrlKey || e.shiftKey || e.button !== 0) return;
		if (pfad_ohne !== ziel) bereich_getippt(ziel, aktiv === ziel);
		if (aktiv !== ziel) return;
		e.preventDefault();
		if (pfad_ohne !== ziel) {
			void goto(pfad(ziel));
			return;
		}
		const ruhig = matchMedia('(prefers-reduced-motion: reduce)').matches;
		window.scrollTo({ top: 0, behavior: ruhig ? 'auto' : 'smooth' });
	}

	/*
	 * Öffnet sich die Tastatur, schrumpft nur der sichtbare Ausschnitt
	 * (visualViewport), und Safari setzt feste Elemente je nach Fassung
	 * mal hinter, mal auf die Tastatur. Damit die Leiste nie über der
	 * Tastatur schwebt, tritt sie zurück, solange diese offen ist.
	 */
	let tastatur_offen = $state(false);

	/*
	 * Tastenkürzel fürs iPad mit Tastatur und den Mac (2026-12-05).
	 * keyboards.md: die gewohnten Kürzel, wenige eigene. ⌘1–⌘5 wechseln
	 * den Bereich (wie die Seitenleiste in Mail und Notizen), ⌘N setzt
	 * den Cursor ins Feld für Neues, ⌘F in die Suche, wo es eine gibt –
	 * sonst bleibt ⌘F die Suche des Browsers.
	 */
	function kuerzel(e: KeyboardEvent) {
		umschalter_taste(e);
		// ctrl ⌘ S blendet die Seitenleiste ein und aus, wie in den
		// Programmen von Apple am iPad und am Mac (2026-12-10).
		if (e.metaKey && e.ctrlKey && !e.altKey && !e.shiftKey && e.key.toLowerCase() === 's') {
			if (!breit() || station || !page.data.benutzer || document.querySelector('dialog[open]')) return;
			e.preventDefault();
			seitenleiste_umschalten();
			return;
		}
		if (!(e.metaKey || e.ctrlKey) || e.altKey || e.shiftKey) return;
		// Die Scanstation hört selbst auf die Tastatur; ⌘1–⌘5 führten dort weg.
		if (station) return;
		const taste = e.key.toLowerCase();
		const blatt = document.activeElement?.closest('dialog[open]') ?? document.querySelector('dialog[open]');
		if (blatt && taste !== 'f') return;
		const nr = Number(e.key);
		if (nr >= 1 && nr <= bereiche.length) {
			e.preventDefault();
			const ziel = bereiche[nr - 1].pfad;
			if (pfad_ohne !== ziel) bereich_getippt(ziel, aktiv === ziel);
			void goto(pfad(ziel));
			return;
		}
		const felder =
			taste === 'n' ? 'form.eingabe input[name]:not([type=hidden]), #vorschlagsfeld' : taste === 'f' ? 'input[type=search]' : null;
		// Nur ein sichtbares: Die Spalte mit den Rezepten ist im schmalen Fenster ausgeblendet, ihr Suchfeld steht trotzdem zuerst da.
		const bereich = blatt ?? document.querySelector('main');
		const ziel = felder && bereich && [...bereich.querySelectorAll<HTMLInputElement>(felder)].find((x) => x.getClientRects().length > 0);
		if (!ziel) return;
		e.preventDefault();
		document.documentElement.classList.remove('zeiger');
		ziel.focus();
		ziel.select();
	}

	/**
	 * Die Scanstation im HWR (2026-12-06) läuft als Vollbild ohne Tab-Leiste
	 * und Seitenleiste: ein Gerät an der Wand, kein Ort zum Wechseln. Ebenso
	 * das Aufnehmen beim Kochen (rezepte/[id]/aufnehmen).
	 */
	const station = $derived(pfad_ohne.startsWith('/vorrat/station') || /^\/rezepte\/(?:[^/]+\/)?aufnehmen/.test(pfad_ohne));

	/*
	 * Offline-Mittelweg (2026-12-05): Verbindung beobachten, wartende
	 * Haken nachsenden, und beim Wechsel in den Hintergrund die Liste
	 * frisch merken lassen – das ist meist der Moment vor dem Laden.
	 *
	 * Erst wenn jemand angemeldet ist (2026-12-30): Vorher leitet /live um,
	 * und nach dem Anmelden stand bis zu eine Minute „Ohne Verbindung“ da.
	 * Die Scanstation ist keine Person, darf aber mithören.
	 */
	const hoert_zu = $derived(Boolean(page.data.benutzer) || station);
	$effect(() => {
		if (!hoert_zu) return;
		const aus = untrack(verbindung_beobachten);
		const versteckt = () => document.visibilityState === 'hidden' && liste_merken_lassen();
		document.addEventListener('visibilitychange', versteckt);
		return () => {
			aus();
			document.removeEventListener('visibilitychange', versteckt);
		};
	});

	/** Der Rezepteditor füllt am Telefon den Bildschirm, ab 768 × 500 px bleibt die Seitenleiste daneben. */
	const editor = $derived(/^\/rezepte\/[^/]+\/bearbeiten/.test(pfad_ohne));

	const zaehler = $derived(
		page.data.zaehler as { liste: number; vorrat: number } | undefined
	);
	const zahl_fuer_bereich = (pfad: string) => {
		const n = zaehler?.[pfad.slice(1) as 'liste' | 'vorrat'];
		return n ? n : null;
	};
	onMount(() => {
		const vv = window.visualViewport;
		if (!vv) return;
		const pruefen = () => (tastatur_offen = window.innerHeight - vv.height > 150);
		vv.addEventListener('resize', pruefen);
		return () => vv.removeEventListener('resize', pruefen);
	});

	/*
	 * Startfehler von WebKit (in der Torterei am 2026-11-29 am iPhone
	 * gefunden, dasselbe CSS wie hier): Beim Start der Home-Bildschirm-App
	 * sitzt die Leiste nicht ganz unten, erst nach dem ersten Scrollen.
	 * iOS rechnet feste Elemente erst beim Scrollen neu. Darum nach dem
	 * Start und nach jeder Rückkehr in die App einmal unsichtbar um einen
	 * Pixel hin und zurück scrollen. Die Position bleibt gleich.
	 */
	onMount(() => {
		const anstossen = () =>
			requestAnimationFrame(() => {
				const y = window.scrollY;
				window.scrollTo(0, y + 1);
				window.scrollTo(0, y);
			});
		const sichtbar = () => document.visibilityState === 'visible' && anstossen();
		anstossen();
		const spaet = setTimeout(anstossen, 400);
		window.addEventListener('pageshow', anstossen);
		window.addEventListener('orientationchange', anstossen);
		document.addEventListener('visibilitychange', sichtbar);
		return () => {
			clearTimeout(spaet);
			window.removeEventListener('pageshow', anstossen);
			window.removeEventListener('orientationchange', anstossen);
			document.removeEventListener('visibilitychange', sichtbar);
		};
	});
</script>

<svelte:window
	onkeydown={kuerzel}
	onclickcapture={(e) => {
		doppelklick(e);
		if (!e.defaultPrevented) tipp_weiterreichen(e);
	}}
	ondragover={nicht_oeffnen}
	ondrop={nicht_oeffnen}
	onpointerdowncapture={(e) => {
		aufgesetzt(e);
		document.documentElement.classList.add('zeiger');
	}}
	onkeydowncapture={(e) => {
		gehalten(e);
		// Fokusrahmen nur für die Tastatur (app.css, `html.zeiger`).
		if (e.key === 'Tab' || e.key.startsWith('Arrow')) document.documentElement.classList.remove('zeiger');
	}}
/>

<div
	class="geruest"
	class:ohne-navigation={!page.data.benutzer || station}
	class:editor
	data-seitenleiste={seitenleiste}
>
	<!--
		Dieselben fünf Ziele, drei Darstellungen. Die Umschaltung hängt am
		verfügbaren Platz, nicht am Gerät – layout.md > Size classes:
		"Determine layout based on size classes, not device type or
		orientation." Unter 768 px Breite oder 500 px Höhe die schwebende Tab-Kapsel unten (iPhone),
		bis 1099 px eine schmale Leiste links (iPad hochkant), darüber die
		Seitenleiste, die sich zur schmalen Leiste einklappen lässt.
	-->
	<!-- Abgemeldet (styr-intern #51): keine Bereiche, die nur zur Anmeldung führen. -->
	{#if page.data.benutzer && !station}
		<nav
			class="navigation glas"
			class:tastatur_offen
			class:klein={kapsel.klein}
			class:ohne-linse={aktiv_stelle < 0}
			style:--n={bereiche.length}
			style:--i={Math.max(aktiv_stelle, 0)}
			aria-label="Bereiche"
		>
			<div class="kopf">
				<!-- Nur in der Seitenleiste sichtbar: der Name der App oben, wie in
				     Mail oder Notizen am iPad (sidebars.md). -->
				<p class="app-name" aria-hidden="true">Styr</p>
				<button
					type="button"
					class="umschalter"
					aria-label={seitenleiste === 'auf' ? 'Seitenleiste ausblenden' : 'Seitenleiste einblenden'}
					aria-expanded={seitenleiste === 'auf'}
					title={seitenleiste === 'auf' ? 'Seitenleiste ausblenden (ctrl ⌘ S)' : 'Seitenleiste einblenden (ctrl ⌘ S)'}
					onclick={seitenleiste_umschalten}
				>
					<Symbol name="seitenleiste" groesse="1.35em" />
				</button>
			</div>
			<div class="tabs">
				<!-- Die Linse gleitet hinter den gewählten Tab (tab-bars.md). -->
				<span class="linse" aria-hidden="true"></span>
				<ul>
					{#each bereiche as bereich (bereich.pfad)}
						{@const ist_aktiv = aktiv === bereich.pfad}
						<li>
							<a
								href={pfad(bereich.pfad)}
								aria-current={ist_aktiv ? 'page' : undefined}
								class:aktiv={ist_aktiv}
								onclick={(e) => tab_tippen(e, bereich.pfad)}
							>
								<Symbol name={bereich.symbol} gefuellt={ist_aktiv} />
								<span class="name">{bereich.name}</span>
								{#if zahl_fuer_bereich(bereich.pfad)}
									<span class="zahl">
										<span class="nur-vorlesen">,</span>
										{zahl_fuer_bereich(bereich.pfad)}
									</span>
								{/if}
							</a>
						</li>
					{/each}
				</ul>
			</div>
			<!-- Ab 768 × 500 px das Profil, am iPhone steht es im Seitenkopf. Unten,
			     abgesetzt von den Bereichen; die Einstellungen stehen wie
			     diese im Inhaltsbereich (2026-12-13). -->
			<a
				class="profil"
				class:aktiv={pfad_ohne.startsWith('/einstellungen')}
				href={pfad('/einstellungen')}
				aria-label="Angemeldet als {page.data.benutzer.anzeigename}. Einstellungen"
				aria-current={pfad_ohne.startsWith('/einstellungen') ? 'page' : undefined}
			>
				<Plakette
					anzeigename={page.data.benutzer.anzeigename}
					bildUrl={page.data.benutzer.bildUrl}
					farbe={page.data.benutzer.farbe}
					groesse={28}
				/>
				<span class="name">{page.data.benutzer.anzeigename}</span>
			</a>
		</nav>
		<!-- Weicher Rand unten hinter der Kapsel: Inhalt blendet aus, statt
		     hart an sie zu stoßen (scroll-views.md › Scroll edge effects). -->
		<div class="rand-unten" class:tastatur_offen aria-hidden="true"></div>
	{/if}

	{#if page.data.benutzer}<Aktualisieren />{/if}
	<!-- Auch vor der Anmeldung: Kommt dort keine Antwort, sagt es sonst niemand. -->
	<Hinweis />
	{#if page.data.benutzer}
		<EinstellungenBlatt />
		{#if !station}<Klopft />{/if}
	{/if}

	<main>
		{@render children()}
	</main>
</div>

<style>
	.geruest {
		min-height: 100dvh;
		display: grid;
		/* Platz, den die Seitenleiste links belegt; Hinweis und
		   Aktualisieren rechnen damit (2026-12-10). */
		--seitenleiste-platz: 0px;
	}

	main {
		min-width: 0;
		/* Die schmale Titelleiste reicht mit ihrem Grund über die Spalte
		   hinaus bis an den Rand (Seitenkopf, ZurueckLeiste); `clip`
		   schneidet das am Rand von main ab, ohne – wie `hidden` – einen
		   eigenen Scrollbereich zu öffnen, an dem `sticky` hängen bliebe. */
		overflow-x: clip;
		/* Reicht die Hoehe bis zur Seite durch, damit ein leerer
		   Zustand sich mittig setzen kann statt oben zu kleben. */
		display: flex;
		flex-direction: column;
	}

	.navigation ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	.navigation a {
		position: relative;
		display: flex;
		align-items: center;
		text-decoration: none;
		/* color.md › Liquid Glass color: Die übrigen Symbole stehen in
		   Textfarbe, nur das gewählte trägt den Akzent. */
		color: var(--text);
		-webkit-tap-highlight-color: transparent;
		/* accessibility.md: 44x44pt Standard auf Mobilgeraeten. */
		min-height: var(--treffflaeche);
		transition: color 0.2s ease;
	}

	.navigation a.aktiv {
		color: var(--akzent);
	}

	.tabs {
		position: relative;
	}

	/* Die Linse: neutral, gleitet mit einem kleinen Nachfedern zum neuen
	   Tab. Bei „Bewegung reduzieren“ springt sie (app.css). */
	.linse {
		position: absolute;
		pointer-events: none;
		background: var(--linse);
		border-radius: var(--radius-rund);
		transition:
			left 0.42s cubic-bezier(0.3, 1.45, 0.5, 1),
			opacity 0.2s ease;
	}

	.ohne-linse .linse {
		opacity: 0;
	}

	.app-name,
	.zahl,
	.umschalter,
	.rand-unten {
		display: none;
	}

	.kopf {
		display: contents;
	}

	.navigation .profil {
		display: none;
	}

	.umschalter {
		place-items: center;
		flex: 0 0 auto;
		width: var(--treffflaeche);
		height: var(--treffflaeche);
		padding: 0;
		border: 0;
		border-radius: 50%;
		background: none;
		color: var(--text);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.umschalter:active {
		opacity: 0.6;
	}

	/* Beschriftung nur für VoiceOver, wo nur Symbole stehen. */
	.navigation .name {
		position: absolute;
		width: 1px;
		height: 1px;
		margin: -1px;
		overflow: hidden;
		clip-path: inset(50%);
		white-space: nowrap;
	}

	/* ---------- Kompakt: Tab-Kapsel unten (iPhone) ---------- */
	@media (width < 768px), (height < 500px) {
		.editor .navigation,
		.editor .rand-unten {
			display: none;
		}

		main {
			/* Platz fuer die Kapsel, damit der letzte Listeneintrag
			   nicht dauerhaft darunter liegt. */
			padding-bottom: calc(var(--kapsel-unten) + var(--kapsel-hoehe) + var(--raum-4));
		}

		/* Schwebt 16 px vom Rand; Radius 29 und der Abstand unten ergeben
		   die Rundung der Bildschirmecke (tab-bars.md, iOS 26). */
		.navigation {
			position: fixed;
			left: max(var(--raum-4), env(safe-area-inset-left));
			right: max(var(--raum-4), env(safe-area-inset-right));
			bottom: var(--kapsel-unten);
			z-index: 10;
			height: var(--kapsel-hoehe);
			/* Leisten wachsen kaum mit, sonst schöben die Symbole bei der größten Schrift aus der Kapsel. */
			font-size: min(1em, 20px);
			padding: 5px;
			border-radius: calc(var(--kapsel-hoehe) / 2);
			transition: transform 0.28s cubic-bezier(0.3, 0.9, 0.4, 1);
		}

		/* Beim Runterscrollen kleiner: 303 × 49 statt 361 × 58 pt am
		   iPhone mit 393 pt. Als Ganzes skaliert, damit nichts neu
		   umbricht; Abstand und Platz im Inhalt bleiben gleich. */
		.navigation.klein {
			transform: scale(0.84);
		}

		/* Trefffläche über die ganze Höhe der Kapsel: klein noch 49 pt
		   statt 40 (accessibility.md: 44 pt). */
		.navigation .tabs a::before {
			content: '';
			position: absolute;
			inset: -5px 0;
		}

		@media (prefers-reduced-motion: reduce) {
			.navigation.klein {
				transform: none;
			}
		}

		.navigation.tastatur_offen,
		.rand-unten.tastatur_offen {
			visibility: hidden;
		}

		.tabs {
			height: 100%;
		}

		.navigation ul {
			display: grid;
			grid-template-columns: repeat(var(--n), 1fr);
			height: 100%;
		}

		.navigation a {
			justify-content: center;
			height: 100%;
		}

		.linse {
			top: 0;
			bottom: 0;
			left: calc(var(--i) * 100% / var(--n));
			width: calc(100% / var(--n));
		}

		/* Weicher Rand hinter der Kapsel: Der Inhalt wird kurz davor
		   unscharf und blendet aus (scroll-views.md › Scroll edge effects).
		   Zwei Stufen, die untere stärker, damit die Unschärfe zunimmt
		   statt einzusetzen (2026-12-14, aus der Torterei). Die Masken
		   sitzen auf den Pseudo-Elementen: Eine Maske am Rand selbst nähme
		   ihnen den Hintergrund. */
		.rand-unten {
			display: block;
			position: fixed;
			left: 0;
			right: 0;
			bottom: 0;
			height: calc(var(--kapsel-unten) + var(--kapsel-hoehe) + 3rem);
			z-index: 9;
			pointer-events: none;
			background: linear-gradient(
				to top,
				color-mix(in srgb, var(--flaeche-tief) 70%, transparent) 20%,
				transparent 85%
			);
		}

		.rand-unten::before,
		.rand-unten::after {
			content: '';
			position: absolute;
			inset: 0;
		}

		.rand-unten::before {
			-webkit-backdrop-filter: blur(3px);
			backdrop-filter: blur(3px);
			-webkit-mask-image: linear-gradient(to bottom, transparent, #000 30%);
			mask-image: linear-gradient(to bottom, transparent, #000 30%);
		}

		.rand-unten::after {
			-webkit-backdrop-filter: blur(12px);
			backdrop-filter: blur(12px);
			-webkit-mask-image: linear-gradient(to bottom, transparent 18%, #000 60%);
			mask-image: linear-gradient(to bottom, transparent 18%, #000 60%);
		}
	}

	/* ---------- Weit: feste Seitenleiste (iPad, Mac) ---------- */
	/* Seit 2026-12-13: Ab 768 × 500 px eine ruhige, deckende Spalte an der Kante, ohne Glas:
	   Hinter ihr läuft nichts durch, was durchscheinen könnte. Ab 1100 × 500 px
	   mit Namen, darunter oder eingeklappt als schmale Leiste mit Symbol,
	   kleinem Namen und Zahl. */
	@media (min-width: 768px) and (min-height: 500px) {
		.geruest:not(.ohne-navigation) {
			--seitenleiste-platz: calc(84px + env(safe-area-inset-left));
			grid-template-columns: var(--seitenleiste-platz) 1fr;
		}

		.navigation {
			position: sticky;
			top: 0;
			align-self: start;
			display: flex;
			flex-direction: column;
			height: 100dvh;
			overflow-y: auto;
			padding: max(var(--raum-4), env(safe-area-inset-top)) var(--raum-2) var(--raum-4);
			padding-left: calc(var(--raum-2) + env(safe-area-inset-left));
			background: var(--seitengrund);
			border-right: 0.5px solid var(--linie);
			box-shadow: none;
		}

		.linse {
			display: none;
		}

		.navigation ul {
			display: flex;
			flex-direction: column;
			gap: var(--raum-2);
		}

		.navigation a {
			flex-direction: column;
			justify-content: center;
			gap: 3px;
			min-height: 58px;
			border-radius: var(--radius);
			color: var(--text-zweit);
		}

		/* Schmal trägt nur das Symbol die Farbe, in einer flachen Kapsel,
		   der Name steht darunter im Akzent (2026-12-13). Der ganze
		   Eintrag gefüllt war fast quadratisch und sah aus wie ein
		   App-Symbol. Die übrigen Symbole bleiben grau, damit Farbe immer
		   „hier bist du“ heißt – bewusst anders als sidebars.md, wo sie
		   von Haus aus den Akzent tragen. */
		.navigation li :global(svg) {
			box-sizing: content-box;
			padding: 3px 15px;
			border-radius: var(--radius-rund);
		}

		.navigation a.aktiv {
			color: var(--akzent);
		}

		.navigation li a.aktiv :global(svg) {
			background: var(--akzent-voll);
			color: var(--text-auf-voll);
		}

		.navigation li a:hover:not(.aktiv) :global(svg) {
			background: var(--linse);
		}

		.navigation .name {
			position: static;
			width: auto;
			height: auto;
			margin: 0;
			overflow: visible;
			clip-path: none;
			font-size: 0.6875rem;
			font-weight: 500;
		}

		.navigation a.aktiv .name {
			font-weight: 650;
		}

		/* Das Profil sitzt unten. sidebars.md rät, dort nichts Wichtiges
		   abzulegen, weil ein Fenster am Mac unten verdeckt sein kann; die
		   Einstellungen braucht man selten. */
		.navigation .profil {
			display: flex;
			flex: 0 0 auto;
			margin-top: auto;
		}

		.navigation .profil .name {
			max-width: 100%;
			overflow: hidden;
			text-overflow: ellipsis;
			white-space: nowrap;
		}

		/* Das Bild bekommt statt der Kapsel einen Ring. */
		.navigation .profil.aktiv > :global(:first-child) {
			border-radius: 50%;
			box-shadow:
				0 0 0 2px var(--seitengrund),
				0 0 0 4px var(--akzent-voll);
		}

		/* Schmal: die Zahl klein neben dem Symbol, ohne eigenen Grund – der
		   schnitt bei zwei Stellen den Einkaufswagen an. */
		.navigation .zahl {
			display: block;
			position: absolute;
			top: 1px;
			left: calc(50% + 15px);
			color: var(--text-zweit);
			font-size: 0.6875rem;
			font-weight: 600;
			line-height: 17px;
			font-variant-numeric: tabular-nums;
		}

		/* Dort stünde sie in der Kapsel; sie steht auch oben auf der Seite.
		   Vorgelesen wird sie weiter. */
		.navigation a.aktiv .zahl {
			opacity: 0;
		}
	}

	@media (min-width: 1100px) and (min-height: 500px) {
		.kopf {
			display: flex;
			align-items: center;
			justify-content: center;
			min-height: var(--treffflaeche);
			margin-bottom: var(--raum-2);
		}

		.umschalter {
			display: grid;
			color: var(--text-zweit);
		}

		.umschalter:hover {
			background: var(--linse);
		}

		.geruest:not(.ohne-navigation):not([data-seitenleiste='zu']) {
			--seitenleiste-platz: calc(240px + env(safe-area-inset-left));
		}

		.geruest:not([data-seitenleiste='zu']) .navigation {
			padding-left: calc(var(--raum-3) + env(safe-area-inset-left));
			padding-right: var(--raum-3);
		}

		.geruest:not([data-seitenleiste='zu']) .kopf {
			justify-content: space-between;
			padding-left: var(--raum-3);
		}

		.geruest:not([data-seitenleiste='zu']) .app-name {
			display: block;
			font-size: var(--titel-1);
			font-weight: 700;
			letter-spacing: -0.01em;
			color: var(--text);
		}

		.geruest:not([data-seitenleiste='zu']) .navigation ul {
			gap: 2px;
		}

		.geruest:not([data-seitenleiste='zu']) .navigation a {
			flex-direction: row;
			justify-content: flex-start;
			gap: var(--raum-3);
			min-height: var(--treffflaeche);
			padding: var(--raum-2) var(--raum-3);
			border-radius: var(--radius-rund);
			color: var(--text);
		}

		/* Offen ist der Eintrag eine flache Zeile, da trägt sie die Farbe ganz. */
		.geruest:not([data-seitenleiste='zu']) .navigation a.aktiv {
			background: var(--akzent-voll);
			color: var(--text-auf-voll);
		}

		.geruest:not([data-seitenleiste='zu']) .navigation a:hover:not(.aktiv) {
			background: var(--linse);
		}

		.geruest:not([data-seitenleiste='zu']) .navigation li a :global(svg) {
			padding: 0;
			border-radius: 0;
			background: none;
		}

		.geruest:not([data-seitenleiste='zu']) .navigation a:not(.aktiv) :global(svg) {
			color: var(--text-zweit);
		}

		/* Ein rotes Bild auf Beere oder Terrakotta: ein Ring trennt das Bild vom Grund. */
		.geruest:not([data-seitenleiste='zu']) .navigation .profil.aktiv > :global(:first-child) {
			box-shadow: 0 0 0 1.5px var(--text-auf-voll);
		}

		.geruest:not([data-seitenleiste='zu']) .navigation .name {
			font-size: var(--koerper);
			font-weight: 500;
		}

		.geruest:not([data-seitenleiste='zu']) .navigation .zahl {
			position: static;
			margin-left: auto;
			font-size: var(--unterzeile);
			font-weight: 400;
		}

		.geruest:not([data-seitenleiste='zu']) .navigation a.aktiv .zahl {
			opacity: 1;
			color: var(--text-auf-voll);
		}
	}

	/* Ohne Transparenz: Die Linse bekommt einen Rand im Akzent, damit
	   der gewählte Tab nicht nur an der Farbe hängt. */
	@media (prefers-reduced-transparency: reduce), (prefers-contrast: more) {
		.linse {
			box-shadow: inset 0 0 0 1.5px var(--akzent);
		}

		.rand-unten {
			background: none;
		}

		.rand-unten::before,
		.rand-unten::after {
			display: none;
		}
	}
</style>
