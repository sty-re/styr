<script lang="ts">
	import { statusmeldung } from '#lib/statusmeldung';
	import { onMount, untrack } from 'svelte';
	import { enhance } from '$app/forms';
	import type { SubmitFunction } from '$app/forms';
	import { menge_zeigen } from '#lib/menge';
	import Seite from '#lib/components/Seite.svelte';
	import Abschnittskopf from '#lib/components/Abschnittskopf.svelte';
	import Seitenkopf from '#lib/components/Seitenkopf.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { kurzdatum, kurztag, tag_verschieben, tagesname } from '#lib/termine';
	import { wann_text, type RezeptGedaechtnis } from '#lib/gedaechtnis';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { nach_tageswechsel_laden } from '#lib/tageswechsel';
	import { langer_druck } from '#lib/druck';
	import { live_verbinden } from '#lib/live';
	import { absenden, NEU, netz_sicher, uebernehmen } from '#lib/netz';
	import { geloescht_melden } from '#lib/rueckgaengig';
	import { stelle_halten } from '#lib/stelle';
	import { pfad } from '#lib/pfad';
	import { zuletzt } from '#lib/zuletzt.svelte';
	import Formblatt from '#lib/components/Formblatt.svelte';
	import Zahlfeld from '#lib/components/editor/Zahlfeld.svelte';
	import Kontextmenue, { type Eintrag } from '#lib/components/Kontextmenue.svelte';
	import type { PageData, ActionData } from './$types';

	let { data, form }: { data: PageData; form: ActionData } = $props();

	/* Plant, kocht oder räumt jemand anderes, steht es hier gleich mit da. */
	onMount(() => live_verbinden(['essensplan', 'vorrat', 'liste', 'kochen']));

	/** Der Tag, dessen Eingabe gerade offen steht. */
	let offener_tag: string | null = $state(null);

	/** Bis die Antwort da ist, zählt nur der erste Tipp: Sonst steht dasselbe Essen zweimal im Plan. Kommt keine, geht es nach einer Weile wieder. */
	const ANTWORT_MS = 15_000;
	function einmal(absenden: SubmitFunction): SubmitFunction {
		let seit = 0;
		return async (a) => {
			if (Math.abs(Date.now() - seit) < ANTWORT_MS) return a.cancel();
			seit = Date.now();
			const danach = await absenden(a);
			return async (eingang) => {
				seit = 0;
				await danach?.(eingang);
			};
		};
	}

	/* Enter im Textfeld (am iPhone „Fertig“) trägt den Text ein. Ohne das
	   schickt der Browser den ersten Absendeknopf im Formular mit – das ist
	   der erste Chip „Lange nicht gegessen“, und der gewinnt (styr-intern #11). */
	function enter_traegt_ein(e: KeyboardEvent & { currentTarget: HTMLInputElement }) {
		if (e.key !== 'Enter' || e.isComposing) return;
		e.preventDefault();
		const formular = e.currentTarget.form;
		formular?.requestSubmit(formular.querySelector<HTMLButtonElement>('button.sichern'));
	}

	/* Der Abschnitt ab heute hat keine Angabe in der Adresse, sonst zeigte
	   ein Lesezeichen darauf morgen den Tag von gestern. */
	const weg_zu = (tag: string) => pfad(tag === data.heute ? '/essen' : `/essen?woche=${tag}`);
	const frueher = $derived(weg_zu(tag_verschieben(data.tage[0], -7)));
	const spaeter = $derived(weg_zu(tag_verschieben(data.tage[0], 7)));

	/* Nach einer Aktion geht SvelteKit auf die Adresse aus `action`. Ohne
	   den Tag darin sprang man beim Planen späterer Tage zurück zu heute. */
	const woche = $derived(page.url.searchParams.get('woche'));
	const aktion = (name: string) => (woche ? `?woche=${encodeURIComponent(woche)}&/${name}` : `?/${name}`);


	const eintraege_am = (tag: string) => data.eintraege.filter((e) => e.datum === tag);

	/** "Heute bis Sa, 19.12.", sonst "So, 20.12. bis Sa, 26.12." */
	const spanne = $derived(
		`${data.tage[0] === data.heute ? 'Heute' : kurztag(data.tage[0])} bis ${kurztag(data.tage[6])}`
	);

	const geplant = $derived(data.eintraege.length);

	/** "Gulasch · vor 3 Wochen" – das Gedächtnis gleich in der Auswahl. */
	function auswahl_text(r: RezeptGedaechtnis): string {
		if (r.demnaechst) return `${r.titel} · geplant am ${kurzdatum(r.demnaechst)}`;
		if (r.zuletzt) return `${r.titel} · ${wann_text(r.zuletzt, data.heute)}`;
		return r.titel;
	}


	/* --- Kontextmenü am Essen (2026-12-05) ---------------------------
	   Langes Drücken: Rezept öffnen, einen Tag schieben, aus dem Plan
	   nehmen. Das „×“ bleibt als sichtbarer Weg (context-menus.md:
	   nichts nur im Menü). */
	type Geplant = (typeof data.eintraege)[number];
	let menue = $state<{ e: Geplant; anker: DOMRect } | null>(null);
	const menue_eintraege = $derived.by((): Eintrag[] => {
		if (!menue) return [];
		const e = menue.e;
		const name = `„${e.titel ?? e.freitext}“`;
		const zu = (f: () => void) => () => {
			menue = null;
			f();
		};
		const liste: Eintrag[] = [];
		if (e.rezeptId)
			liste.push(
				{ text: 'Rezept öffnen', tun: zu(() => goto(rezept_weg(e))) },
				{ text: 'Portionen', wert: String(portionen_von(e)), tun: zu(() => portionen_oeffnen(e)) }
			);
		liste.push(
			{ text: 'Einen Tag früher', tun: zu(() => absenden('verschieben', { id: e.id, um: '-1' }, name)) },
			{ text: 'Einen Tag später', tun: zu(() => absenden('verschieben', { id: e.id, um: '1' }, name)) },
			{
				text: 'Aus dem Plan nehmen',
				zerstoerend: true,
				tun: zu(() => herausnehmformulare[e.id]?.requestSubmit())
			}
		);
		return liste;
	});

	/* --- Aus dem Plan nehmen ------------------------------------------ *
	 * Mit „Rückgängig“ wie überall. Geht die Zeile, rückt das nächste Essen
	 * unter den Finger, und ein Doppeltipp nähme es mit. Deshalb hält
	 * lib/stelle.ts die Stelle des „×“ noch einen Augenblick fest.        */
	const herausnehmformulare: Record<string, HTMLFormElement | undefined> = $state({});
	let geht: { id: string; knopf: Element | null } | null = null;
	const herausnehmen = (e: Geplant): SubmitFunction => {
		const name = `„${e.titel ?? e.freitext}“`;
		const melden = geloescht_melden(`${name} herausgenommen`, name);
		return (a) => {
			geht = { id: e.id, knopf: a.formElement.querySelector('.weg') };
			return melden(a);
		};
	};
	$effect.pre(() => {
		// Noch vor der Änderung, danach steht der Knopf nicht mehr da.
		const noch_da = new Set(data.eintraege.map((e) => e.id));
		if (!geht || noch_da.has(geht.id)) return;
		untrack(() => stelle_halten(geht?.knopf));
		geht = null;
	});

	/** Was im Plan für mehr steht, soll auch am Rezept für mehr stehen. */
	const rezept_weg = (e: Geplant) => pfad(`/rezepte/${e.rezeptId}${e.portionen === null ? '' : `?portionen=${e.portionen}`}`);

	/* --- Für wie viele (2026-12-23) ---------------------------------- */
	const portionen_von = (e: Geplant) => e.portionen ?? e.im_rezept ?? 1;
	let fuer = $state<{ id: string; name: string; im_rezept: number | null; vorher: number; zahl: number } | null>(null);
	const fuer_gezeigt = zuletzt(() => fuer);
	function portionen_oeffnen(e: Geplant) {
		fuer = { id: e.id, name: e.titel ?? 'Essen', im_rezept: e.im_rezept, vorher: portionen_von(e), zahl: portionen_von(e) };
	}
	function portionen_sichern() {
		const f = fuer;
		fuer = null;
		if (f && f.zahl !== f.vorher) void absenden('portionen', { id: f.id, portionen: f.zahl === f.im_rezept ? '' : String(f.zahl) }, `„${f.name}“`);
	}

	/* --- Noch besorgen (2026-12-13, vorher „Was fehlt“ mit allem) ------
	   Oben nur, was nicht reicht oder was Styr nicht vergleichen kann; was
	   da ist, steht zugeklappt darunter. „fehlt“ braucht kein Wort, das
	   sagt schon die Überschrift – die beiden Sonderfälle schon. */
	type Bedarf = (typeof data.bedarf)[number];
	const worte: Partial<Record<Bedarf['zustand'], string>> = { knapp: 'zu wenig', unklar: 'andere Einheit' };
	const besorgen = $derived(data.bedarf.filter((b) => b.zustand !== 'da'));
	const schon_da = $derived(data.bedarf.filter((b) => b.zustand === 'da'));
	let da_offen = $state(false);
	const sachen = (n: number) => `${n} ${n === 1 ? 'Sache' : 'Sachen'}`;

	/* Was in der nötigen Menge auf der Liste steht, ist erledigt genug: Dann
	   zählt nicht mehr, wie viel davon da ist. Beides zusammen machte die
	   Zeile hoch. */
	function zusatz(b: Bedarf): string {
		if (b.zustand === 'da') return '';
		if (b.stehtAufDerListe && b.fehlt_noch) return `${menge_zeigen(b.aufDerListe, b.einheit)} auf der Liste`;
		if (b.stehtAufDerListe) return 'steht auf der Liste';
		return b.zustand === 'knapp' && b.vorhanden !== null ? `${menge_zeigen(b.vorhanden, b.einheit)} da` : '';
	}
</script>

<svelte:head><title>Essen – Styr</title></svelte:head>
<svelte:document onvisibilitychange={() => nach_tageswechsel_laden(data.heute)} />

{#snippet zutat(b: Bedarf)}
	<li>
		<div class="zeile trennt">
			<div class="text">
				<div class="titel-zeile">
					<span class="name">{b.name}</span>
					{#if worte[b.zustand]}<span class="marke {b.zustand}">{worte[b.zustand]}</span>{/if}
				</div>
				<p class="woher">{b.rezepte.join(', ')}</p>
			</div>

			<div class="mengen">
				<span class="menge">{menge_zeigen(b.menge, b.einheit)}</span>
				{#if zusatz(b)}<span class="vorhanden">{zusatz(b)}</span>{/if}
			</div>
		</div>
	</li>
{/snippet}

<Seite>
	<Seitenkopf
		titel="Essen"
		unterzeile={geplant > 0 ? `${geplant} Essen geplant` : undefined}
	/>

	<!-- Andere Tage stehen in der Adresse: Ein Blick auf die nächsten
	     sieben überlebt damit das Neuladen und lässt sich verschicken. -->
	<nav class="wochenwahl" aria-label="Zeitraum">
		<a href={frueher} aria-label="Sieben Tage zurück"><Symbol name="winkel-links" groesse="1.1em" /></a>
		<span class="spanne">{spanne}</span>
		<a href={spaeter} aria-label="Sieben Tage weiter"><Symbol name="winkel-rechts" groesse="1.1em" /></a>
	</nav>

	{#if form?.fehler}
		<p class="fehler" role="alert">{form.fehler}</p>
	{/if}

	<ul class="tage">
		{#each data.tage as tag (tag)}
			{@const essen = eintraege_am(tag)}
			<li class:heute={tag === data.heute}>
				<!--
					Der Griff zum Planen steht in der Kopfzeile, nicht
					darunter: Ein leerer Tag war sonst eine Karte, die zu
					zwei Dritteln aus Luft bestand – auf dem iPad sieben
					Mal untereinander.
				-->
				<div class="kopf">
					<span class="wochentag">{tagesname(tag)}</span>
					<span class="datum">{kurzdatum(tag)}</span>

					{#if offener_tag !== tag}
						<button type="button" class="hinzu treffziel" onclick={() => (offener_tag = tag)}>
							<Symbol name="plus" groesse="1em" />
							{essen.length === 0 ? 'Essen planen' : 'noch etwas'}
						</button>
					{/if}
				</div>

				{#each essen as e (e.id)}
					<div class="essen" use:langer_druck={(rechteck) => (menue = { e, anker: rechteck })}>
						{#if e.rezeptId}
							<!-- Bild im Link: Die ganze linke Hälfte der Zeile führt zum
							     Rezept, mindestens 44 pt hoch (#UX-3, vorher nur der Text
							     mit 24 pt). -->
							<a class="titel" href={rezept_weg(e)}>
								{#if e.hatBild}
									<img src={pfad(`/rezepte/${e.rezeptId}/bild`)} alt="" loading="lazy" />
								{/if}
								<span class="titel-text">
									<span>{e.titel}</span>
									{#if data.ablauf[e.id]}<span class="ablauf">{data.ablauf[e.id]}</span>{/if}
								</span>
							</a>
						{:else}
							<span class="titel frei">{e.freitext}</span>
						{/if}

						{#if e.rezeptId}
							<button type="button" class="fuer" aria-label="{e.titel}: {portionen_von(e)} {portionen_von(e) === 1 ? 'Portion' : 'Portionen'}, ändern" onclick={() => portionen_oeffnen(e)}>
								<Symbol name="person" groesse="1.05em" />{portionen_von(e)}
							</button>
						{/if}

						<form method="POST" action={aktion('entfernen')} bind:this={herausnehmformulare[e.id]} use:enhance={herausnehmen(e)}>
							<input type="hidden" name="id" value={e.id} />
							<button type="submit" class="weg treffziel" aria-label="{e.titel ?? e.freitext} aus dem Plan nehmen">
								<Symbol name="kreuz" groesse="0.85em" />
							</button>
						</form>
					</div>
				{/each}

				{#if offener_tag === tag}
					<form
						method="POST"
						action={aktion('planen')}
						class="planen"
						use:enhance={einmal(
							netz_sicher(
								'das Essen',
								async (eingang) => {
									if (eingang.result.type === 'success') offener_tag = null;
									await uebernehmen(eingang);
								},
								NEU
							)
						)}
					>
						<input type="hidden" name="datum" value={tag} />

						{#if data.lange_nicht.length > 0}
							<div class="lange-nicht">
								<span class="lange-nicht-titel" id="lange-{tag}">Lange nicht gegessen</span>
								<ul class="chips" aria-labelledby="lange-{tag}">
									{#each data.lange_nicht as r (r.id)}
										<li>
											<button
												type="submit"
												name="rezept_id"
												value={r.id}
												aria-label="{r.titel} am {tagesname(tag)} planen, zuletzt {wann_text(r.zuletzt, data.heute)}"
											>
												{r.titel}
												<span class="wann">{r.zuletzt ? wann_text(r.zuletzt, data.heute) : 'neu'}</span>
											</button>
										</li>
									{/each}
								</ul>
							</div>
						{/if}

						<label class="nur-vorlesen" for="rezept-{tag}">Rezept</label>
						<select id="rezept-{tag}" name="rezept_id">
							<option value="">– Rezept wählen –</option>
							{#each data.rezepte as r (r.id)}
								<option value={r.id}>{auswahl_text(r)}</option>
							{/each}
						</select>

						<label class="nur-vorlesen" for="frei-{tag}">Oder etwas anderes</label>
						<input
							id="frei-{tag}"
							name="freitext"
							type="text"
							placeholder="oder: Reste, essen gehen …"
							maxlength="120"
							autocomplete="off"
							enterkeyhint="done"
							onkeydown={enter_traegt_ein}
						/>

						<div class="planen-fuss">
							<button type="button" class="textknopf treffziel" onclick={() => (offener_tag = null)}>
								Abbrechen
							</button>
							<button type="submit" class="sichern">Eintragen</button>
						</div>
					</form>
				{/if}
			</li>
		{/each}
	</ul>

	<!-- --- Noch besorgen --- Nicht bei vergangenen Tagen: Dafür kauft
	     niemand mehr ein. -->
	{#if !data.vorbei}
		<section class="bedarf" aria-labelledby="besorgen-titel">
			<Abschnittskopf id="besorgen-titel" titel="Noch besorgen">
				{#if data.fehlt > 0}
					<form method="POST" action={aktion('auf_die_liste')} use:enhance={netz_sicher('die Einkaufsliste')}>
						<input type="hidden" name="ab" value={data.tage[0]} />
						<button type="submit" >{sachen(data.fehlt)} auf die Liste</button>
					</form>
				{/if}
			</Abschnittskopf>

			{#if form?.eingetragen !== undefined}
				<p class="meldung" use:statusmeldung>
					{form.eingetragen === 0
						? 'Es fehlte nichts – die Liste bleibt, wie sie ist.'
						: `${sachen(form.eingetragen)} auf die Einkaufsliste geschrieben.`}
				</p>
			{/if}

			{#if data.bedarf.length === 0}
				<p class="hinweis">
					Sobald ein Rezept im Plan steht, rechnet Styr hier seine Zutaten gegen
					den Vorrat. Freie Einträge wie „Reste“ zählen nicht mit – sie haben
					keine Zutaten.
				</p>
			{:else}
				<div class="karte">
					{#if besorgen.length > 0}
						<ul class="zeilen">
							{#each besorgen as b (b.lebensmittelId + (b.einheit ?? ''))}{@render zutat(b)}{/each}
						</ul>
					{/if}
					{#if schon_da.length > 0}
						<button
							type="button"
							class="zeile schon-da"
							aria-expanded={da_offen}
							aria-controls="schon-da"
							onclick={() => (da_offen = !da_offen)}
						>
							<span>
								{#if besorgen.length === 0}Alles da · {sachen(schon_da.length)}
								{:else}{sachen(schon_da.length)} {schon_da.length === 1 ? 'ist' : 'sind'} schon da{/if}
							</span>
							<span class="pfeil" class:zu={!da_offen}><Symbol name="winkel-unten" groesse="1.1em" /></span>
						</button>
						<ul class="zeilen" id="schon-da" hidden={!da_offen}>
							{#each schon_da as b (b.lebensmittelId + (b.einheit ?? ''))}{@render zutat(b)}{/each}
						</ul>
					{/if}
				</div>

				<p class="hinweis klein">
					Styr bucht nichts von selbst vom Vorrat ab – ein Plan ist eine
					Absicht, kein Beleg. Nach „Fertig“ im Kochmodus fragt Styr unter
					Heute, was verbraucht ist.
				</p>
			{/if}
		</section>
	{/if}
</Seite>

<Formblatt tippen offen={fuer !== null} titel={fuer_gezeigt.wert?.name ?? ''} klein onschliessen={portionen_sichern} onweg={fuer_gezeigt.leeren}>
	{#snippet rechts()}
		<button type="button" class="kopfknopf fett" onclick={portionen_sichern}>Fertig</button>
	{/snippet}
	{#if fuer_gezeigt.wert}
		{@const zahl = fuer?.zahl ?? fuer_gezeigt.wert.zahl}
		<Zahlfeld
			wert={zahl}
			ganz
			beschriftung="Portionen"
			weiter={(w, r) => Math.min(99, Math.max(1, (w ?? 1) + r))}
			onwert={(w) => fuer && w && (fuer.zahl = Math.min(99, Math.max(1, w)))}
		>
			<span class="wort">{zahl === 1 ? 'Portion' : 'Portionen'}</span>
		</Zahlfeld>
	{/if}
</Formblatt>

<Kontextmenue
	offen={menue !== null}
	anker={menue?.anker ?? null}
	titel={menue ? (menue.e.titel ?? menue.e.freitext ?? undefined) : undefined}
	eintraege={menue_eintraege}
	onschliessen={() => (menue = null)}
/>

<style>
	/* --- Woche wählen --- */
	.wochenwahl {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-2);
		background: var(--flaeche);
		min-height: var(--zeile);
		border-radius: var(--radius);
		padding: 0 var(--raum-2);
		margin-bottom: var(--raum-4);
	}

	.wochenwahl a {
		display: grid;
		place-items: center;
		width: var(--treffflaeche);
		height: var(--treffflaeche);
		color: var(--akzent);
		font-size: var(--titel-2);
		line-height: 1;
		text-decoration: none;
		-webkit-tap-highlight-color: transparent;
	}

	.spanne {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
	}

	.fehler,
	.meldung {
		font-size: var(--unterzeile);
		margin: calc(var(--raum-3) * -1) 0 var(--raum-4);
		padding: 0 var(--raum-2);
	}

	.fehler {
		color: var(--schwere-kritisch);
	}

	/* Steht unter der Überschrift „Noch besorgen“, beim Knopf. */
	.meldung {
		color: var(--text-zweit);
		margin: 0 0 var(--raum-2);
		padding: 0 var(--raum-4);
	}

	/* --- Die sieben Tage --- */
	.tage {
		list-style: none;
		margin: 0 0 var(--raum-5);
		padding: 0;
		display: grid;
		/* Nicht breiter als die Seite, auch wenn der Inhalt es gern wäre. */
		grid-template-columns: minmax(0, 1fr);
		gap: var(--raum-2);
	}

	.tage > li {
		background: var(--flaeche);
		border-radius: var(--radius);
		padding: var(--raum-3) var(--raum-4);
	}

	/* Heute ist der Tag, auf den man zuerst schaut: zart getönt wie die
	   Essen-Kachel unter Heute (2026-12-13, vorher ein Akzentrahmen).
	   Grau wäre auf der Tönung zu schwach, deshalb kräftiger. */
	.tage > li.heute {
		--text-zweit: color-mix(in srgb, var(--text) 78%, transparent);
		--text-dritt: var(--text-zweit);
		background: var(--akzent-leise);
	}

	@media (prefers-contrast: more) {
		.tage > li.heute {
			box-shadow: inset 0 0 0 1px var(--akzent);
		}
	}

	.kopf {
		display: flex;
		/* Bei großer Schrift rückt „+ noch etwas“ ganz unter den Tag. */
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 var(--raum-2);
		min-height: var(--treffflaeche-eng);
	}

	/* Schiebt den Planen-Griff ans andere Ende der Kopfzeile. */
	.kopf .hinzu {
		margin-left: auto;
	}

	.wochentag {
		font-size: var(--unterzeile);
		font-weight: 600;
	}

	.datum {
		font-size: var(--fussnote);
		color: var(--text-zweit);
	}

	.essen {
		/* Langer Druck gehört dem eigenen Menü, nicht Safaris Linkvorschau. */
		-webkit-touch-callout: none;
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		padding-top: var(--raum-2);
	}

	/* Auch ohne Rezeptlink braucht das Kreuz Abstand zum Planen darüber. */
	.essen:has(.frei) {
		padding-top: var(--raum-4);
	}

	.tage > li:has(.frei) {
		padding-block: var(--raum-2);
	}

	.essen img {
		flex: 0 0 auto;
		width: 44px;
		height: 44px;
		border-radius: var(--radius-klein);
		object-fit: cover;
		background: var(--ruhend);
	}

	.essen .titel {
		flex: 1;
		min-width: 0;
		font-size: var(--koerper);
		color: var(--akzent);
		text-decoration: none;
		overflow-wrap: anywhere;
	}

	a.titel {
		display: flex;
		align-items: center;
		gap: var(--raum-3);
		min-height: var(--treffflaeche);
	}

	a.titel span {
		min-width: 0;
	}

	/* Titel und darunter der Hinweis aus styr-intern #86 („Mozzarella läuft vorher ab · bis So“). */
	.titel-text {
		display: flex;
		flex-direction: column;
	}

	.ablauf {
		font-size: var(--fussnote);
		color: var(--schwere-warnung);
	}

	.essen .titel.frei {
		color: var(--text);
	}

	/* Für wie viele: ruhig neben dem Namen, voll zu treffen. */
	.fuer {
		flex: 0 0 auto;
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 4px;
		min-width: var(--treffflaeche);
		min-height: var(--treffflaeche);
		padding: 0;
		border: none;
		background: none;
		color: var(--text-zweit);
		font: inherit;
		font-size: var(--unterzeile);
		font-variant-numeric: tabular-nums;
		cursor: pointer;
		-webkit-tap-highlight-color: transparent;
	}

	.wort {
		min-height: 44px;
		line-height: 44px;
		font-size: 1.2rem;
		font-weight: 600;
		color: var(--text-zweit);
	}

	.weg {
		flex: 0 0 auto;
		display: grid;
		place-items: center;
		padding: 0;
		width: var(--treffflaeche-eng);
		height: var(--treffflaeche-eng);
		border: none;
		background: none;
		color: var(--text-dritt);
		font-size: var(--titel-3);
		line-height: 1;
		cursor: pointer;
	}

	.hinzu {
		display: flex;
		align-items: center;
		gap: 6px;
		padding: var(--raum-1) 0;
		border: none;
		background: none;
		color: var(--akzent);
		font-size: var(--unterzeile);
		white-space: nowrap;
		cursor: pointer;
	}

	/* --- Eintragen --- */
	.planen {
		display: flex;
		flex-wrap: wrap;
		gap: var(--raum-2);
		padding-top: var(--raum-3);
	}

	/* Vorschläge beim Planen (2026-12-04): ein Tipp trägt ein. */
	.lange-nicht {
		flex: 1 1 100%;
		min-width: 0;
	}
	.lange-nicht-titel {
		display: block;
		color: var(--text-zweit);
		font-size: var(--fussnote);
		margin-bottom: var(--raum-1);
	}
	.chips {
		list-style: none;
		margin: 0;
		padding: 0 0 var(--raum-1);
		display: flex;
		gap: var(--raum-2);
		overflow-x: auto;
		scrollbar-width: none;
		-webkit-overflow-scrolling: touch;
	}
	.chips::-webkit-scrollbar {
		display: none;
	}
	.chips li {
		flex: 0 0 auto;
	}
	.chips button {
		display: inline-flex;
		align-items: baseline;
		gap: 6px;
		min-height: 36px;
		padding: 0 var(--raum-3);
		border: 0.5px solid var(--linie);
		border-radius: var(--radius-rund);
		background: var(--flaeche);
		color: var(--text);
		font-size: var(--unterzeile);
		line-height: 36px;
		white-space: nowrap;
		cursor: pointer;
	}
	.chips button:active {
		background: var(--flaeche-gedrueckt);
	}
	.wann {
		color: var(--text-zweit);
		font-size: var(--fussnote);
	}

	.planen select,
	.planen input {
		flex: 1 1 10rem;
		/* Eine Auswahl ist sonst so breit wie ihr längster Eintrag: Bei einem langen Rezeptnamen lag „Eintragen“ neben dem Bildschirm. */
		min-width: 0;
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-3);
		border: none;
		border-radius: var(--radius-rund);
		background: var(--flaeche-tief);
		color: var(--text);
		font-size: var(--koerper);
	}

	/* Am Telefon steht die Auswahl allein, am Mac neben dem Textfeld. */
	.planen select {
		flex-basis: 16rem;
	}

	.planen-fuss {
		flex: 1 1 100%;
		display: flex;
		align-items: center;
		justify-content: flex-end;
		gap: var(--raum-3);
	}

	.textknopf {
		background: none;
		border: none;
		color: var(--akzent);
		font-size: var(--unterzeile);
		cursor: pointer;
		padding: var(--raum-1) var(--raum-2);
	}

	.sichern {
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-5);
		border: none;
		border-radius: var(--radius-rund);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font-size: var(--koerper);
		font-weight: 500;
		cursor: pointer;
	}

	.sichern:disabled {
		background: var(--ruhend);
		color: var(--ruhend-inhalt);
		cursor: default;
	}

	/* --- Noch besorgen --- */
	.karte {
		background: var(--flaeche);
		border-radius: var(--radius);
		overflow: hidden;
	}

	.zeilen {
		list-style: none;
		margin: 0;
		padding: 0;
	}

	/* Zusammengefasst, was da ist (disclosure-controls.md: „hide details
	   until they’re relevant“). */
	.schon-da {
		width: 100%;
		border: none;
		background: none;
		font: inherit;
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		text-align: left;
		cursor: pointer;
	}

	.schon-da:active {
		background: var(--flaeche-gedrueckt);
	}

	.pfeil {
		display: grid;
		color: var(--akzent);
		transition: transform 0.2s ease;
	}

	.pfeil.zu {
		transform: rotate(-90deg);
	}

	@media (prefers-reduced-motion: reduce) {
		.pfeil {
			transition: none;
		}
	}

	.zeile {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--raum-3);
		padding: var(--raum-2) var(--raum-4);
		min-height: var(--zeile);
	}

	.text {
		min-width: 0;
	}

	.titel-zeile {
		display: flex;
		align-items: baseline;
		gap: var(--raum-2);
		flex-wrap: wrap;
	}

	.name {
		font-size: var(--koerper);
	}

	/* Farbe trägt nie allein die Aussage (color.md) – daneben steht
	   immer das Wort. */
	.marke {
		font-size: var(--bildunterschrift);
		font-weight: 600;
		padding: 2px var(--raum-2);
		border-radius: var(--radius-rund);
	}

	.marke.knapp {
		color: var(--schwere-warnung);
		background: var(--schwere-warnung-leise);
	}

	.marke.unklar {
		color: var(--text-zweit);
		background: var(--ruhend);
	}

	.woher {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		margin-top: 2px;
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}

	.mengen {
		flex: 0 0 auto;
		display: flex;
		flex-direction: column;
		align-items: flex-end;
	}

	.menge {
		font-family: var(--schrift-menge);
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		font-variant-numeric: tabular-nums;
	}

	.vorhanden {
		font-size: var(--bildunterschrift);
		color: var(--text-zweit);
	}

	.hinweis {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		padding: 0 var(--raum-4);
	}

	.hinweis.klein {
		font-size: var(--fussnote);
		padding-top: var(--raum-2);
	}
</style>
