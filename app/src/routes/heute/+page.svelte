<script lang="ts">
	/**
	 * Heute (2026-12-06, Entwurf „C2 · Kacheln als Startseite“).
	 *
	 * Wie Widgets auf dem Home-Bildschirm: Jede Kachel zeigt einen Stand
	 * und führt mit einem Tipp in ihren Bereich. Nichts wird hier
	 * bearbeitet – Mengen ändern sich nur in Liste und Vorrat
	 * (`buchen()`), Essen wird nur im Essensplan geplant.
	 *
	 * Die Zahlen kommen aus `zaehler()` im Layout, dieselben wie in der
	 * Seitenleiste, damit beide nie Verschiedenes sagen.
	 */
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { aufzaehlen } from '#lib/aufzaehlen';
	import { live_verbinden } from '#lib/live';
	import { uhr } from '#lib/uhr';
	import { nach_tageswechsel_laden } from '#lib/tageswechsel';
	import { nach_safari } from '#lib/nach_safari';
	import { pfad } from '#lib/pfad';
	import Seite from '#lib/components/Seite.svelte';
	import Seitenkopf from '#lib/components/Seitenkopf.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import type { Zaehler } from '#lib/server/zaehler';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	const zaehler = $derived(page.data.zaehler as Zaehler | undefined);
	const liste = $derived(zaehler?.liste ?? 0);
	const eingang = $derived(zaehler?.eingang ?? 0);
	const knapp = $derived((zaehler?.vorrat ?? 0) - eingang);

	/* --- Mitkochen (2026-12-14) --------------------------------------- *
	 * Kocht gerade jemand, steht es ganz oben. Blättert jemand oder startet
	 * einen Timer, kommt das über den Live-Kanal; die Sekunden zählt die
	 * Seite selbst, ab dem Moment, in dem die Daten ankamen.             */
	onMount(() => live_verbinden(['kochen', 'essensplan', 'vorrat', 'liste']));
	let jetzt = $state(Date.now());
	const kochen = $derived.by(() => {
		const an = Date.now();
		return data.kochen.map((k) => ({ ...k, timer: k.timer.map((t) => ({ id: t.id, ende: an + t.rest_ms })) }));
	});
	$effect(() => {
		if (!kochen.some((k) => k.timer.length > 0)) return;
		jetzt = Date.now();
		const takt = setInterval(() => (jetzt = Date.now()), 500);
		return () => clearInterval(takt);
	});
	const rest = (ende: number) => Math.max(0, Math.ceil((ende - jetzt) / 1000));
	const wer = (namen: string[]) =>
		namen.length === 0
			? 'Der Timer läuft noch'
			: namen.length === 1
				? `${namen[0]} kocht gerade`
				: `${namen.slice(0, -1).join(', ')} und ${namen.at(-1)} kochen gerade`;

	const als_datum = (tag: string) => {
		const [j, m, t] = tag.split('-').map(Number);
		return new Date(Date.UTC(j, m - 1, t));
	};
	const lang = new Intl.DateTimeFormat('de-DE', {
		weekday: 'long',
		day: 'numeric',
		month: 'long',
		timeZone: 'UTC'
	});
	const kurz = new Intl.DateTimeFormat('de-DE', { weekday: 'short', timeZone: 'UTC' });
	const wochentag = (tag: string) => kurz.format(als_datum(tag)).replace('.', '');

	const offen_fehlt = $derived(data.fehlt.filter((f) => !f.aufDerListe));
	const essen_zeile = $derived.by(() => {
		if (data.essen.length === 0) return null;
		if (offen_fehlt.length > 0) {
			return { art: 'knapp', text: `Es fehlt: ${aufzaehlen(offen_fehlt.map((f) => f.name), 3)}` };
		}
		if (data.fehlt.length > 0) return { art: 'neutral', text: 'Was fehlt, steht auf der Liste' };
		if (data.einkaufsstand === 'da') return { art: 'gut', text: 'Alles da' };
		return null;
	});

	/**
	 * Die kleinen Kacheln; die Scans nur, wenn welche warten. „Bald
	 * wieder dran“ und die Scans führen an den Anfang ihres Bereichs, nicht
	 * per Anker in die Mitte: Beide Abschnitte stehen dort ganz oben, und
	 * ein Anker schob das Eingabefeld der Liste unter die Titelleiste.
	 *
	 * Unter der Zahl die Namen (2026-12-13): was, nicht nur wie viel. Bei
	 * den Scans nicht, die haben oft noch keinen.
	 */
	const klein = $derived(
		[
			{
				pfad: '/liste',
				symbol: 'liste' as const,
				zahl: liste,
				text: liste === 0 ? 'Nichts zu kaufen' : liste === 1 ? 'Sache auf der Liste' : 'Sachen auf der Liste',
				namen: data.namen.liste
			},
			{
				pfad: '/vorrat',
				symbol: 'vorrat' as const,
				zahl: knapp,
				text: knapp === 0 ? 'Alles reicht' : 'knapp oder bald alle',
				namen: data.namen.vorrat
			},
			{
				pfad: '/liste',
				symbol: 'wiederholen' as const,
				zahl: data.bald_dran.length,
				text: data.bald_dran.length === 0 ? 'Nichts bald wieder dran' : 'bald wieder dran',
				namen: data.bald_dran
			},
			eingang > 0
				? {
						pfad: '/vorrat',
						symbol: 'strichcode' as const,
						zahl: eingang,
						text: eingang === 1 ? 'Scan wartet' : 'Scans warten',
						namen: []
					}
				: null,
			data.pflege
				? {
						/* Führt aus Styr hinaus: in Home Assistant auf die Seite dort, sonst nach Pleje. */
						...(page.data.basis && data.pflege.ha_pfad
							? { extern: data.pflege.ha_pfad, target: '_top' }
							: { extern: data.pflege.link, target: '_blank' }),
						symbol: 'pflege' as const,
						zahl: data.pflege.jetzt,
						text:
							data.pflege.jetzt === 0
								? 'Alles gepflegt'
								: data.pflege.ueberfaellig > 0
									? `zu pflegen, ${data.pflege.ueberfaellig === data.pflege.jetzt ? '' : `${data.pflege.ueberfaellig} `}überfällig`
									: 'zu pflegen',
						namen: data.pflege.namen
					}
				: null
		].filter((k) => k !== null)
	);
</script>

<svelte:head>
	<title>Heute – Styr</title>
</svelte:head>
<svelte:document onvisibilitychange={() => nach_tageswechsel_laden(data.heute)} />

<Seite>
	<Seitenkopf titel="Heute" unterzeile={lang.format(als_datum(data.heute))} />

	<div class="kacheln">
		{#each kochen as k (k.rezeptId)}
			<a class="kachel breit kocht" href={pfad(`/rezepte/${k.rezeptId}?kochen=1`)}>
				<span class="kopf">
					<Symbol name="kochen" groesse="1.3em" />
					<span class="text">{wer(k.namen)}</span>
					{#each k.timer.slice(0, 2) as t (t.id)}
						<span class="timer" role="timer">{rest(t.ende) > 0 ? uhr(rest(t.ende)) : 'Zeit ist um'}</span>
					{/each}
				</span>
				<span class="titel">{k.titel}</span>
				{#if k.schritt > 0 || k.namen.length > 0}
					<span class="text stelle">
						{k.schritt > 0 ? `Schritt ${k.schritt} von ${k.schritte} · ${k.text}` : 'Zutaten bereitstellen'}
					</span>
				{/if}
				<span class="mitkochen">Mitkochen</span>
			</a>
		{/each}

		{#each data.gekocht as g (g.id)}
			<a class="kachel breit geplant" class:mit-foto={g.hatBild} href={pfad(`/rezepte/${g.rezeptId}?verbraucht=1`)}>
				<Symbol name="kochen" groesse="1.3em" />
				<span class="titel">{g.titel} gekocht</span>
				<span class="text neutral">Was ist verbraucht? Vorrat anpassen</span>
				{#if g.hatBild}
					<img src={pfad(`/rezepte/${g.rezeptId}/bild`)} alt="" />
				{/if}
			</a>
		{/each}

		{#if !data.essen_gekocht}
			<a class="kachel breit" class:geplant={data.essen.length > 0} class:mit-foto={data.foto} href={pfad('/essen')}>
				<Symbol name="essen" groesse="1.3em" />
				{#if data.essen.length > 0}
					<span class="titel">{data.essen.join(' · ')}</span>
					{#if essen_zeile}
						<span class="text {essen_zeile.art}">{essen_zeile.text}</span>
					{/if}
				{:else}
					<span class="titel leise">Heute ist nichts geplant</span>
					<span class="text">Im Essensplan eintragen</span>
				{/if}
				{#if data.foto}
					<!-- Schmuck: Der Name des Essens steht daneben. -->
					<img src={pfad(`/rezepte/${data.foto}/bild`)} alt="" />
				{/if}
			</a>
		{/if}

		{#each klein as k, i (k.symbol)}
			<!-- Ohne Adresse für den Browser zeigt die Kachel von Pleje nur den Stand. -->
			<!-- svelte-ignore a11y_no_static_element_interactions (nur der Link bekommt einen Klick) -->
			<svelte:element
				this={'extern' in k && !k.extern ? 'div' : 'a'}
				class="kachel"
				class:breit={klein.length % 2 === 1 && i === klein.length - 1}
				href={'extern' in k ? k.extern : pfad(k.pfad)}
				target={'extern' in k && k.extern ? k.target : undefined}
				rel={'extern' in k && k.extern ? 'noopener external' : undefined}
				onclick={'extern' in k && k.target === '_blank' ? nach_safari : undefined}
			>
				<Symbol name={k.symbol} groesse="1.3em" />
				{#if k.zahl > 0}
					<span class="zahl">{k.zahl}</span>
				{/if}
				<span class="text" class:allein={k.zahl === 0}>{k.text}</span>
				{#if k.zahl > 0 && k.namen.length > 0}
					<span class="namen">{aufzaehlen(k.namen, 4)}</span>
				{/if}
			</svelte:element>
		{/each}

		<a class="kachel breit" href={pfad('/essen')}>
			<Symbol name="kalender" groesse="1.3em" />
			<ul class="woche">
				{#each data.woche as w (w.tag)}
					<li>
						<span class="tag">{wochentag(w.tag)}</span>
						<span class:leise={w.essen.length === 0}>
							{w.essen.length > 0 ? w.essen.join(' · ') : 'noch offen'}
						</span>
					</li>
				{/each}
			</ul>
		</a>
	</div>
</Seite>

<style>
	.kacheln {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--raum-3);
	}

	/* Ab Platz für vier: die breiten Kacheln über zwei Spalten. */
	@media (min-width: 1000px) {
		.kacheln {
			grid-template-columns: repeat(4, minmax(0, 1fr));
		}
	}

	.kachel {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--raum-1);
		min-height: 6.5rem;
		padding: var(--raum-3) var(--raum-4);
		background: var(--flaeche);
		border-radius: var(--radius);
		color: var(--text);
		text-decoration: none;
		-webkit-tap-highlight-color: transparent;
		transition: background 0.15s ease;
	}

	.kachel:active {
		background: var(--flaeche-gedrueckt);
	}

	@media (hover: hover) {
		.kachel:hover {
			background: var(--flaeche-gedrueckt);
		}
	}

	/* Heute gibt es etwas: zart getönt, wie der heutige Tag unter Essen
	   (2026-12-13). Ohne Plan bleibt die Kachel weiß. Grau wäre auf der
	   Tönung zu schwach, dort steht die normale Textfarbe. */
	.kachel.geplant {
		background: var(--akzent-leise);
	}

	.kachel.geplant:active {
		background: color-mix(in srgb, var(--akzent) 12%, var(--akzent-leise));
	}

	@media (hover: hover) {
		.kachel.geplant:hover {
			background: color-mix(in srgb, var(--akzent) 6%, var(--akzent-leise));
		}
	}

	.kachel:focus-visible {
		outline: 2px solid var(--akzent);
		outline-offset: 2px;
	}

	.kachel > :global(svg) {
		color: var(--akzent);
		margin-bottom: var(--raum-1);
	}

	.breit {
		grid-column: span 2;
	}

	/* Das Foto des Rezepts füllt die rechte Seite bis an den Rand. */
	.mit-foto {
		--foto: min(34%, 14rem);
		position: relative;
		overflow: hidden;
		padding-right: calc(var(--foto) + var(--raum-3));
	}

	.mit-foto img {
		position: absolute;
		inset: 0 0 0 auto;
		width: var(--foto);
		height: 100%;
		object-fit: cover;
		background: var(--ruhend);
	}

	/* Kocht gerade jemand: Das ist jetzt dran, also getönt wie das Essen
	   von heute, und als Einzige mit einem gefüllten Knopf. */
	.kocht {
		background: var(--akzent-leise);
	}

	.kopf {
		display: flex;
		align-items: center;
		gap: var(--raum-2);
		width: 100%;
	}

	.kopf > :global(svg) {
		flex: none;
		color: var(--akzent);
	}

	.kopf > .text {
		flex: 1;
		min-width: 0;
	}

	.kocht .text {
		color: var(--text);
	}

	.timer {
		font-family: var(--schrift-menge);
		font-weight: 600;
		font-variant-numeric: tabular-nums;
		color: var(--akzent);
	}

	.stelle {
		display: -webkit-box;
		-webkit-box-orient: vertical;
		-webkit-line-clamp: 2;
		line-clamp: 2;
		overflow: hidden;
	}

	.mitkochen {
		display: grid;
		place-items: center;
		min-height: 44px;
		margin-top: var(--raum-2);
		padding: 0 var(--raum-5);
		border-radius: var(--radius-rund);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font-weight: 600;
	}

	.titel {
		font-size: var(--titel-3);
		font-weight: 600;
		line-height: 1.25;
	}

	/* Die Zahlen in der runden Schrift, wie jede Menge in Styr. */
	.zahl {
		font-family: var(--schrift-menge);
		font-size: var(--titel-1);
		font-weight: 600;
		line-height: 1;
		font-variant-numeric: tabular-nums;
	}

	.text {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		line-height: 1.35;
		/* Sonst läge ein langes Wort bei großer Schrift unter dem Foto. */
		overflow-wrap: anywhere;
		hyphens: auto;
		hyphenate-limit-chars: 12 5 5;
		-webkit-hyphenate-limit-before: 5;
		-webkit-hyphenate-limit-after: 5;
	}

	.namen {
		font-size: var(--unterzeile);
		line-height: 1.35;
		/* Nur lange Wörter trennen, „Äp-fel“ liest niemand gern. */
		overflow-wrap: anywhere;
		hyphens: auto;
		hyphenate-limit-chars: 12 5 5;
		-webkit-hyphenate-limit-before: 5;
		-webkit-hyphenate-limit-after: 5;
	}

	/* Ohne Zahl steht der Satz allein und darf so kräftig sein wie sie. */
	.text.allein {
		margin-top: auto;
		font-size: var(--koerper);
		color: var(--text);
	}

	.text.neutral {
		color: var(--text);
	}

	.text.gut {
		color: var(--schwere-behoben);
	}

	.text.knapp {
		color: var(--schwere-warnung);
	}

	.leise {
		color: var(--text-zweit);
	}

	.woche {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: 2px;
		width: 100%;
	}

	.woche li {
		display: flex;
		gap: var(--raum-3);
		font-size: var(--hinweis);
		min-width: 0;
	}

	.woche li > span:last-child {
		overflow: hidden;
		text-overflow: ellipsis;
		white-space: nowrap;
	}

	.tag {
		flex: 0 0 2em;
		color: var(--text-zweit);
	}
</style>
