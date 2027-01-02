<script lang="ts">
	import { statusmeldung } from '#lib/statusmeldung';
	import { onMount } from 'svelte';
	import { page } from '$app/state';
	import { enhance } from '$app/forms';
	import { bild_verkleinern } from '#lib/bild';
	import { einstellungs_aktion, neu_laden_holen } from '#lib/einstellungen';
	import { pfad } from '#lib/pfad';
	import { endpunkt_hier } from '#lib/push';
	import Feld from '#lib/components/Feld.svelte';
	import Plakette from '#lib/components/Plakette.svelte';
	import type { ActionData, PageData } from './$types';

	/**
	 * Profil: ein eigenes Bild (auf 512 px verkleinert, wie die
	 * Rezeptbilder im Browser) und, bei einem lokalen Konto, das Passwort.
	 * Ohne eigenes Bild zeigt Styr das vom Anbieter, wenn es eins gibt.
	 */
	let { data, form }: { data: PageData; form: ActionData | null } = $props();

	const aktion = einstellungs_aktion('das Passwort');
	const neu_laden = neu_laden_holen();
	const benutzer = $derived(page.data.benutzer);

	let datei: HTMLInputElement | undefined = $state();
	let bild_laedt = $state(false);
	let bild_fehler = $state<string | null>(null);
	let passwort_form: HTMLFormElement | undefined = $state();
	let endpunkt = $state('');
	onMount(async () => (endpunkt = await endpunkt_hier()));

	const pw_fehler = $derived(form && 'passwort_fehler' in form ? form.passwort_fehler : null);
	const pw_fertig = $derived(form && 'passwort' in form ? form.passwort : null);

	async function bild_senden(methode: 'POST' | 'DELETE', koerper?: Blob) {
		if (!benutzer) return;
		bild_laedt = true;
		bild_fehler = null;
		try {
			const antwort = await fetch(pfad(`/benutzerbild/${benutzer.id}`), {
				method: methode,
				headers: koerper ? { 'content-type': 'image/jpeg' } : {},
				body: koerper,
				signal: AbortSignal.timeout(60_000)
			});
			if (!antwort.ok) throw new Error();
			await neu_laden();
		} catch {
			bild_fehler =
				methode === 'POST' ? 'Das Foto ließ sich nicht sichern.' : 'Das Foto ließ sich nicht entfernen.';
		} finally {
			bild_laedt = false;
			if (datei) datei.value = '';
		}
	}

	async function gewaehlt() {
		const f = datei?.files?.[0];
		if (!f) return;
		try {
			await bild_senden('POST', await bild_verkleinern(f, 512, 0.85));
		} catch {
			bild_fehler = 'Dieses Bild kann Styr nicht lesen.';
		}
	}

	$effect(() => {
		if (pw_fertig) passwort_form?.reset();
	});
</script>

<section>
	<h2>Bild</h2>
	<div class="bild">
		<Plakette anzeigename={benutzer?.anzeigename} bildUrl={benutzer?.bildUrl ?? null} farbe={benutzer?.farbe} groesse={72} />
		<div class="knoepfe">
			<button type="button" class="textknopf treffziel akzent" disabled={bild_laedt} onclick={() => datei?.click()}>
				{data.eigenes_bild ? 'Anderes Foto …' : 'Foto wählen …'}
			</button>
			{#if data.eigenes_bild}
				<button type="button" class="textknopf treffziel rot" disabled={bild_laedt} onclick={() => bild_senden('DELETE')}>
					Foto entfernen
				</button>
			{/if}
		</div>
		<input bind:this={datei} type="file" accept="image/*" hidden onchange={gewaehlt} />
	</div>
	{#if bild_fehler}
		<p class="fussnote fehler" role="alert">{bild_fehler}</p>
	{:else if data.anbieter}
		<p class="fussnote">Ohne eigenes Foto zeigt Styr das Bild aus {data.anbieter}, wenn es dort eins gibt.</p>
	{/if}
</section>

{#if data.lokal}
	<section>
		<h2>Passwort</h2>
		<form
			method="POST"
			action={pfad('/einstellungen/profil?/passwort')}
			class="passwort"
			use:enhance={aktion}
			bind:this={passwort_form}
		>
			<input type="text" name="benutzername" value={benutzer?.benutzername ?? ''} autocomplete="username" hidden />
			<input type="hidden" name="endpunkt" value={endpunkt} />
			<Feld
				label="Bisheriges Passwort"
				name="alt"
				type="password"
				autocomplete="current-password"
				fehler={pw_fehler?.feld === 'alt' ? pw_fehler.text : null}
				required
			/>
			<Feld
				label="Neues Passwort"
				name="neu"
				type="password"
				autocomplete="new-password"
				minlength={10}
				hinweis="Mindestens 10 Zeichen."
				fehler={pw_fehler?.feld === 'neu' ? pw_fehler.text : null}
				required
			/>
			<button type="submit" class="haupt">Passwort ändern</button>
		</form>
		{#if pw_fertig}
			<p class="fussnote" use:statusmeldung>
				Passwort geändert.{pw_fertig.beendet === 1
					? ' Ein anderes Gerät wurde abgemeldet.'
					: pw_fertig.beendet > 1
						? ` ${pw_fertig.beendet} andere Geräte wurden abgemeldet.`
						: ''}
			</p>
		{:else}
			<p class="fussnote">Alle anderen Geräte werden dabei abgemeldet und bekommen keine Mitteilungen mehr. Dieses bleibt angemeldet.</p>
		{/if}
	</section>
{:else if data.anbieter}
	<section>
		<h2>Anmeldung</h2>
		<p class="fussnote">Name, E-Mail und Passwort verwaltet {data.anbieter}. Styr übernimmt Änderungen von dort.</p>
	</section>
{/if}

<style>
	section {
		margin-bottom: var(--raum-5);
	}
	h2 {
		font-size: var(--kopfzeile);
		font-weight: 600;
		line-height: 1.3;
		color: var(--text-zweit);
		padding: 2px var(--raum-4) var(--raum-2);
	}
	.bild {
		display: flex;
		align-items: center;
		gap: var(--raum-4);
		padding: 0 var(--raum-4);
	}
	.knoepfe {
		display: flex;
		flex-direction: column;
		gap: var(--raum-4);
		align-items: flex-start;
	}
	.textknopf {
		background: none;
		border: none;
		font: inherit;
		font-size: var(--koerper);
		cursor: pointer;
		padding: 0;
	}
	.textknopf:disabled {
		opacity: 0.5;
	}
	.akzent {
		color: var(--akzent);
	}
	.rot {
		color: var(--schwere-kritisch);
	}
	.passwort {
		display: flex;
		flex-direction: column;
		gap: var(--raum-3);
		padding: 0 var(--raum-1);
	}
	.haupt {
		min-height: var(--zeile);
		border: none;
		border-radius: var(--radius-rund);
		background: var(--akzent-voll);
		color: var(--text-auf-voll);
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
	.fussnote {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		padding: var(--raum-2) var(--raum-4) 0;
	}
	.fehler {
		color: var(--schwere-kritisch);
	}
</style>
