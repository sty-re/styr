<script lang="ts">
	import Seite from '#lib/components/Seite.svelte';
	import Seitenkopf from '#lib/components/Seitenkopf.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { plan_text, zutaten_text, type Zeile } from '#lib/rezept_uebersicht';
	import { heute_als_text, tag_verschieben } from '#lib/termine';
	import { goto } from '$app/navigation';
	import { cookie_pfad, pfad } from '#lib/pfad';
	import { langer_druck } from '#lib/druck';
	import { absenden } from '#lib/netz';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import Kontextmenue, { type Eintrag } from '#lib/components/Kontextmenue.svelte';
	import { neues_rezept_oeffnen } from '#lib/neues_rezept.svelte';
	import { slide } from 'svelte/transition';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();

	/* Neue Rezepte (seit 2026-12-06): das „+“ – am iPhone hier im Kopf,
	   breit in der Spalte links. Name oder Link, der Dialog hängt am
	   Layout (lib/neues_rezept.svelte.ts). Vorher stand hier ein
	   Eingabefeld, das wie eine zweite Suche aussah. */

	/* --- Gruppierte Liste mit Suche (2026-12-05) ----------------------
	   Vorher Karten im Raster: Rezepte ohne Bild waren schmale Streifen,
	   die mit Bild hohe Kacheln – das Raster sprang. Jetzt eine Liste wie
	   in Notizen und Kontakte (lists-and-tables.md: inset grouped), mit
	   kleinem Vorschaubild links. Ab zwölf Rezepten Abschnitte nach dem
	   Anfangsbuchstaben, darüber ein Suchfeld (search-fields.md). */
	let suche = $state('');
	const norm = (t: string) =>
		t.toLocaleLowerCase('de').normalize('NFD').replace(/[\u0300-\u036f]/g, '');
	const treffer = $derived(
		suche.trim() ? data.rezepte.filter((r) => norm(r.titel).includes(norm(suche.trim()))) : data.rezepte
	);
	const mit_abschnitten = $derived(data.rezepte.length >= 12 && !suche.trim());
	const buchstabe = (t: string) => {
		const b = norm(t.trim()).charAt(0).toLocaleUpperCase('de');
		return /[A-Z]/.test(b) ? b : '#';
	};
	const abschnitte = $derived.by(() => {
		if (treffer.length === 0) return []; // sonst bliebe der Rand der leeren Liste als Strich stehen
		if (!mit_abschnitten) return [['', treffer] as const];
		const m = new Map<string, typeof treffer>();
		for (const r of treffer) {
			const b = buchstabe(r.titel);
			if (!m.has(b)) m.set(b, []);
			m.get(b)!.push(r);
		}
		return [...m.entries()];
	});

	/* --- „Alles da“ und „Fast alles da“, einklappbar ------------------
	   Einklappen gibt es seit dem 2026-12-06, seit dem 2026-12-13 je
	   Abschnitt. Wie in Erinnerungen oder der Dateien-Seitenleiste: Die
	   Überschrift ist der Schalter, der Chevron steht am Ende. Gemerkt
	   wird es je Gerät in einem Cookie, damit der Server die Seite gleich
	   richtig ausliefert – mit localStorage klappte sie erst nach dem
	   Laden zu. */
	let zu_lokal = $state<string[] | null>(null);
	const zu = $derived(zu_lokal ?? data.zu);
	const alles_zu = $derived(data.abschnitte.every((a) => zu.includes(a.schluessel)));
	function umklappen(schluessel: string) {
		zu_lokal = zu.includes(schluessel) ? zu.filter((s) => s !== schluessel) : [...zu, schluessel];
		const sicher = location.protocol === 'https:' ? '; secure' : '';
		document.cookie = `styr_vorrat_zu=${zu_lokal.join(',')}; path=${cookie_pfad('/rezepte')}; max-age=31536000; samesite=lax${sicher}`;
	}
	const ruhig = () =>
		typeof matchMedia !== 'undefined' && matchMedia('(prefers-reduced-motion: reduce)').matches;

	type Rezept = (typeof data.rezepte)[number];
	let menue = $state<{ r: Rezept; anker: DOMRect } | null>(null);
	async function planen(r: Rezept, tage: number) {
		const datum = tag_verschieben(heute_als_text(), tage);
		const ok = await absenden('planen', { datum }, `„${r.titel}“`, `/rezepte/${r.id}`);
		if (ok) hinweis_zeigen({ text: `„${r.titel}“ steht ${tage === 0 ? 'heute' : 'morgen'} auf dem Plan.` });
	}
	const menue_eintraege = $derived.by((): Eintrag[] => {
		if (!menue) return [];
		const r = menue.r;
		const zu = (f: () => void) => () => {
			menue = null;
			f();
		};
		return [
			{ text: 'Öffnen', tun: zu(() => goto(pfad(`/rezepte/${r.id}`))) },
			{ text: 'Heute kochen', tun: zu(() => planen(r, 0)) },
			{ text: 'Morgen kochen', tun: zu(() => planen(r, 1)) },
			{ text: 'Beim Kochen aufnehmen', tun: zu(() => goto(pfad(`/rezepte/aufnehmen?rezept=${r.id}`))) }
		];
	});
</script>

<svelte:head><title>Rezepte – Styr</title></svelte:head>

<!-- Ein Rezept, das geht. Schmal wie die Zeilen unter „Alle Rezepte“,
     breit eine flache Kachel: Bild links, mit und ohne Foto gleich hoch
     (2026-12-13; vorher großes Bild oben, ohne Foto eine graue Fläche). -->
{#snippet kochbar_zeile(z: Zeile)}
	<li>
		<a href={pfad(`/rezepte/${z.id}`)}>
			<span class="kachelbild" aria-hidden="true">
				{#if z.hatBild}<img src={pfad(`/rezepte/${z.id}/bild`)} alt="" loading="lazy" />{:else}<Symbol name="rezepte" groesse="1.2em" />{/if}
			</span>
			<span class="text">
				<span class="name">{z.titel}</span>
				<span class="hinweis" class:fehlt={z.fehlt}>{#if z.bald}<span class="bald">{z.bald}</span>{#if z.hinweis}{' · '}{/if}{/if}{z.hinweis}</span>
			</span>
			<span class="weiter"><Symbol name="winkel-rechts" groesse="22px" /></span>
		</a>
	</li>
{/snippet}

<Seite>
	<Seitenkopf
		titel="Rezepte"
		titel_breit={data.rezepte.length > 0 ? 'Das geht mit dem Vorrat' : undefined}
		unterzeile={data.rezepte.length > 0
			? `${data.rezepte.length} ${data.rezepte.length === 1 ? 'Rezept' : 'Rezepte'}`
			: undefined}
	>
		{#snippet aktion()}
			<a class="neu" aria-label="Beim Kochen aufnehmen" href={pfad('/rezepte/aufnehmen')}><Symbol name="aufnehmen" groesse="1.5em" /></a>
			<button type="button" class="neu" aria-label="Neues Rezept" onclick={neues_rezept_oeffnen}>
				<Symbol name="plus" groesse="1.5em" />
			</button>
		{/snippet}
	</Seitenkopf>

	{#if data.rezepte.length + data.entwuerfe.length === 0}
		<div class="leer">
			<Symbol name="rezepte" groesse="2.4em" />
			<p class="leer-titel">Noch keine Rezepte</p>
			<p class="leer-text">
				Mit + legst du eins an: Ein Name genügt, Zutaten, Bild und Zubereitung
				kommen auf die Seite des Rezepts. Oder füg den Link zu einem Rezept im
				Netz ein, dann holt Styr alles von dort. Was du als Zutat schreibst, kennt Styr auch im
				Vorrat und auf der Einkaufsliste.
			</p>
		</div>
	{/if}

	<!--
		Was geht mit dem Vorrat? Steht oberhalb der Karten, weil es die
		Frage ist, mit der man abends vor dem Kuehlschrank steht.
		"unklar" (andere Einheit) steht dabei, statt zu verschwinden.
	-->
	{#if !suche.trim()}
		{#each data.abschnitte as a (a.schluessel)}
			{@const eingeklappt = zu.includes(a.schluessel)}
			<section class="kochbar" aria-labelledby="kochbar-{a.schluessel}">
				<h2 id="kochbar-{a.schluessel}">
					<button
						type="button"
						class="aufklappen"
						aria-expanded={!eingeklappt}
						aria-controls="kochbar-{a.schluessel}-liste"
						onclick={() => umklappen(a.schluessel)}
					>
						<span class="ueberschrift">{a.titel}</span>
						{#if eingeklappt}<span class="zahl">{a.zeilen.length}</span>{/if}
						<span class="pfeil" class:zu={eingeklappt}><Symbol name="winkel-unten" groesse="20px" /></span>
					</button>
				</h2>
				{#if !eingeklappt}
					<ul id="kochbar-{a.schluessel}-liste" transition:slide={{ duration: ruhig() ? 0 : 220 }}>
						{#each a.zeilen as z (z.id)}{@render kochbar_zeile(z)}{/each}
					</ul>
				{/if}
			</section>
		{/each}
	{/if}

	<!-- Ab 1100 px steht die Liste links in der Spalte (+layout.svelte). -->
	<div class="nur-schmal">
	{#if data.rezepte.length >= 6}
		<label class="suche">
			<Symbol name="suche" groesse="1.15em" />
			<span class="nur-vorlesen">Rezepte durchsuchen</span>
			<input type="search" bind:value={suche} placeholder="Suchen" autocomplete="off" enterkeyhint="search" />
		</label>
	{/if}

	{#if suche.trim() && treffer.length === 0}
		<p class="keine-treffer">Kein Rezept mit „{suche.trim()}“.</p>
	{/if}

	{#each abschnitte as [kopf, rezepte] (kopf)}
		<section class="abschnitt">
			{#if kopf}
				<h2>{kopf}</h2>
			{:else if !suche.trim() && data.abschnitte.length > 0}
				<h2>Alle Rezepte</h2>
			{/if}
			<ul class="zeilen">
				{#each rezepte as r (r.id)}
					<li use:langer_druck={(rechteck) => (menue = { r, anker: rechteck })}>
						<a href={pfad(`/rezepte/${r.id}`)}>
							{#if r.hatBild}
								<img src={pfad(`/rezepte/${r.id}/bild`)} alt="" loading="lazy" />
							{:else}
								<span class="ohne-bild" aria-hidden="true"><Symbol name="rezepte" groesse="1.2em" /></span>
							{/if}
							<span class="text">
								<span class="name">{r.titel}</span>
								<span class="zutaten">
									{[zutaten_text(r.zutaten), plan_text(r, data.heute)].filter(Boolean).join(' · ')}
								</span>
							</span>
							<span class="weiter"><Symbol name="winkel-rechts" groesse="22px" /></span>
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/each}

	{#if data.entwuerfe.length > 0 && !suche.trim()}
		<section class="abschnitt">
			<h2>Entwürfe</h2>
			<ul class="zeilen">
				{#each data.entwuerfe as r (r.id)}
					<li>
						<a href={pfad(r.weg)}>
							{#if r.hatBild}
								<img src={pfad(`/rezepte/${r.id}/bild`)} alt="" loading="lazy" />
							{:else}
								<span class="ohne-bild" aria-hidden="true"><Symbol name="rezepte" groesse="1.2em" /></span>
							{/if}
							<span class="text"><span class="name">{r.titel || 'Ohne Titel'}</span></span>
							<span class="weiter"><Symbol name="winkel-rechts" groesse="22px" /></span>
						</a>
					</li>
				{/each}
			</ul>
		</section>
	{/if}
	</div>

	{#if data.rezepte.length > 0 && alles_zu}
		<p class="waehlen nur-breit">
			{data.abschnitte.length === 0 ? 'Gerade nichts. ' : ''}Wähle links ein Rezept.
		</p>
	{/if}
</Seite>

<Kontextmenue
	offen={menue !== null}
	anker={menue?.anker ?? null}
	titel={menue?.r.titel}
	eintraege={menue_eintraege}
	onschliessen={() => (menue = null)}
/>

<style>
	.nur-breit {
		display: none;
	}


	/* „+“ im Kopf, nur am schmalen Bildschirm – breit steht es in der
	   Spalte (+layout.svelte). Nur das Zeichen in der Akzentfarbe. */
	.neu {
		display: grid;
		place-items: center;
		width: var(--treffflaeche);
		height: var(--treffflaeche);
		padding: 0;
		border: none;
		background: none;
		color: var(--akzent);
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.neu:active {
		opacity: 0.6;
	}

	/* --- Suche --- */
	.suche {
		display: flex;
		align-items: center;
		gap: var(--raum-2);
		padding: 0 var(--raum-3);
		margin-bottom: var(--raum-4);
		min-height: 36px;
		border-radius: var(--radius-klein);
		background: var(--ruhend);
		color: var(--text-zweit);
	}

	.suche input {
		flex: 1;
		min-width: 0;
		min-height: 36px;
		border: none;
		background: none;
		outline: none;
		color: var(--text);
		font-size: var(--koerper);
		-webkit-appearance: none;
		appearance: none;
	}

	.suche input::placeholder {
		color: var(--text-zweit);
	}

	.keine-treffer {
		text-align: center;
		color: var(--text-zweit);
		font-size: var(--unterzeile);
		padding: var(--raum-5) 0;
	}

	/* --- Liste --- */
	.abschnitt + .abschnitt {
		margin-top: var(--raum-4);
	}

	.abschnitt h2 {
		font-size: var(--unterzeile);
		font-weight: 600;
		color: var(--text-zweit);
		margin: 0 0 var(--raum-2) var(--raum-4);
	}

	.zeilen {
		list-style: none;
		margin: 0;
		padding: 0;
		background: var(--flaeche);
		border: 0.5px solid var(--linie);
		border-radius: var(--radius-gross);
		overflow: hidden;
	}

	/* Trennlinie erst ab dem Text, wie in iOS: Das Bild steht frei. */
	.zeilen li + li a {
		box-shadow: inset calc(var(--raum-4) + 44px + var(--raum-3)) 0 0 var(--flaeche),
			inset 0 0.5px 0 var(--linie);
	}

	.zeilen a {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		padding: var(--raum-2) var(--raum-4);
		min-height: 60px;
		text-decoration: none;
		color: var(--text);
		-webkit-tap-highlight-color: transparent;
		-webkit-touch-callout: none;
	}

	.zeilen a:active {
		background: var(--flaeche-gedrueckt);
	}

	.zeilen li + li a:active {
		box-shadow: inset 0 0.5px 0 var(--linie);
	}

	.zeilen img,
	.ohne-bild {
		flex: 0 0 auto;
		width: 44px;
		height: 44px;
		border-radius: var(--radius-klein);
		object-fit: cover;
		background: var(--ruhend);
	}

	.ohne-bild {
		display: grid;
		place-items: center;
		color: var(--text-dritt);
	}

	.text {
		flex: 1;
		min-width: 0;
		display: flex;
		flex-direction: column;
		gap: 2px;
	}

	.name {
		font-size: var(--koerper);
		font-weight: 500;
	}

	.zutaten {
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	/* Schmaler als das Raster des Symbols: Der Winkel soll am Rand der
	   Zeile stehen, die Luft daneben ragt über. */
	.weiter {
		flex: 0 0 auto;
		display: inline-flex;
		justify-content: center;
		width: 8px;
		color: var(--text-dritt);
	}

	.kochbar {
		margin-bottom: var(--raum-5);
	}

	.kochbar h2 {
		font-size: var(--unterzeile);
		font-weight: 600;
		color: var(--text-zweit);
		margin: 0 0 var(--raum-1);
	}

	/* Die ganze Überschrift ist der Schalter, 44 pt hoch (buttons.md);
	   der Text steht trotzdem bündig mit „Alle Rezepte“ darunter. */
	.aufklappen {
		display: flex;
		align-items: center;
		gap: var(--raum-2);
		width: 100%;
		min-height: var(--treffflaeche);
		/* Die Trefffläche ragt über und unter den Text hinaus; die
		   Ränder holen das zurück, damit der Abstand zur Liste derselbe
		   ist wie bei „Alle Rezepte“. */
		margin: -12px 0 -8px;
		padding: 0 var(--raum-4);
		border: none;
		background: none;
		color: inherit;
		font: inherit;
		text-align: left;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.aufklappen:active {
		opacity: 0.6;
	}

	.ueberschrift {
		flex: 1;
	}

	.zahl {
		font-weight: 400;
		font-variant-numeric: tabular-nums;
	}

	/* Chevron am Ende in der Akzentfarbe: unten offen, rechts zu. */
	.pfeil {
		flex: 0 0 auto;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		width: 13px;
		height: 13px;
		color: var(--akzent);
		transition: transform 0.2s ease-out;
	}

	.pfeil.zu {
		transform: rotate(-90deg);
	}

	@media (prefers-reduced-motion: reduce) {
		.pfeil {
			transition: none;
		}
	}

	.kochbar ul {
		list-style: none;
		margin: 0;
		padding: 0;
		background: var(--flaeche);
		border: 0.5px solid var(--linie);
		border-radius: var(--radius-gross);
		overflow: hidden;
	}

	.kochbar a {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		min-height: 60px;
		padding: var(--raum-2) var(--raum-4);
		text-decoration: none;
		color: var(--text);
		-webkit-tap-highlight-color: transparent;
	}

	/* Trennlinie erst ab dem Text, wie bei „Alle Rezepte“. */
	.kochbar li + li a {
		box-shadow: inset calc(var(--raum-4) + 44px + var(--raum-3)) 0 0 var(--flaeche),
			inset 0 0.5px 0 var(--linie);
	}

	.kochbar a:active {
		background: var(--flaeche-gedrueckt);
	}

	.kochbar li + li a:active {
		box-shadow: inset 0 0.5px 0 var(--linie);
	}

	.kachelbild {
		flex: 0 0 auto;
		display: grid;
		place-items: center;
		width: 44px;
		height: 44px;
		border-radius: var(--radius-klein);
		overflow: hidden;
		background: var(--ruhend);
		color: var(--text-dritt);
	}

	.kachelbild img {
		width: 100%;
		height: 100%;
		object-fit: cover;
	}

	.hinweis {
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	/* „fehlt: …“ in der Akzentfarbe, wie in der Spalte (2026-12-06). */
	.hinweis.fehlt {
		color: var(--akzent);
	}

	/* „verbraucht Lauch · heute“ (styr-intern #86) in der Farbe von „bald“ auf der Vorratsseite. */
	.hinweis .bald {
		color: var(--signal-knapp);
	}

	.leer {
		flex: 1;
		display: flex;
		flex-direction: column;
		align-items: center;
		justify-content: center;
		text-align: center;
		gap: var(--raum-2);
		padding: var(--raum-6) 0 var(--raum-7);
		color: var(--text-dritt);
	}

	.leer-titel {
		font-size: var(--titel-3);
		font-weight: 600;
		color: var(--text);
		margin-top: var(--raum-2);
	}

	.leer-text {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		max-width: 26rem;
	}
	/* --- Breit: Liste in der Spalte, hier die Übersicht (2026-12-05) --- */
	@media (min-width: 1100px) {
		.nur-schmal,
		.neu {
			display: none;
		}

		.nur-breit {
			display: block;
		}

		.waehlen {
			margin-top: 18vh;
			text-align: center;
			color: var(--text-zweit);
		}

		.kochbar ul {
			display: grid;
			grid-template-columns: repeat(auto-fill, minmax(min(100%, 15.5rem), 1fr));
			gap: var(--raum-3);
			background: none;
			border: none;
			border-radius: 0;
			overflow: visible;
		}

		.kochbar .weiter {
			display: none;
		}

		.kochbar li a,
		.kochbar li + li a {
			height: 100%;
			padding: var(--raum-2) var(--raum-3) var(--raum-2) var(--raum-2);
			border: 0.5px solid var(--linie);
			border-radius: var(--radius-gross);
			background: var(--flaeche);
			box-shadow: none;
			transition: background 0.15s ease;
		}

		.kochbar li a:hover,
		.kochbar li a:active {
			background: var(--flaeche-gedrueckt);
		}

		.kochbar .name {
			font-weight: 600;
		}

		/* Innen 10 px: Radius der Kachel minus ihr Rand. */
		.kachelbild {
			width: 64px;
			height: 64px;
			border-radius: 10px;
		}
	}
</style>
