<script lang="ts">
	import { bild_verkleinern } from '#lib/bild';
	import { pfad } from '#lib/pfad';
	import Symbol from './Symbol.svelte';

	/**
	 * Foto eines Produkts (2026-12-06, lib/server/produktbild.ts).
	 *
	 * Ohne Foto ein ruhiger Platzhalter. Mit `aenderbar` ist das Feld ein
	 * Knopf: Das iPhone bietet Kamera oder Mediathek an, das Bild wird
	 * hier auf 800 px verkleinert und hochgeladen und ersetzt das von
	 * Open Food Facts.
	 */
	type Foto = { id: string; quelle: 'off' | 'eigen' };
	let {
		produktId,
		foto = $bindable(null),
		groesse = 40,
		aenderbar = false,
		quelle_zeigen = false,
		ongeaendert
	}: {
		produktId: string;
		foto?: Foto | null;
		/** Kantenlänge in px. */
		groesse?: number;
		aenderbar?: boolean;
		/** „Foto: Open Food Facts“ darunter (CC BY-SA verlangt die Quelle). */
		quelle_zeigen?: boolean;
		/** Nach dem Hochladen, etwa um die Liste neu zu laden. */
		ongeaendert?: () => void;
	} = $props();

	let datei: HTMLInputElement | undefined = $state();
	let laedt = $state(false);
	let fehler = $state<string | null>(null);
	let kaputt = $state(false);

	const adresse = $derived(foto ? pfad(`/produktbild/${produktId}?v=${foto.id}`) : null);
	$effect(() => {
		void adresse;
		kaputt = false;
	});

	async function gewaehlt() {
		const f = datei?.files?.[0];
		if (!f) return;
		laedt = true;
		fehler = null;
		try {
			const blob = await bild_verkleinern(f, 800, 0.8);
			const antwort = await fetch(pfad(`/produktbild/${produktId}`), {
				method: 'POST',
				headers: { 'content-type': 'image/jpeg' },
				body: blob,
				// Hängt die Leitung, drehte sich der Kringel sonst für immer.
				signal: AbortSignal.timeout(60_000)
			});
			if (!antwort.ok) throw new Error();
			foto = ((await antwort.json()) as { foto: Foto }).foto;
			ongeaendert?.();
		} catch {
			fehler = 'Das Foto ließ sich nicht sichern.';
		} finally {
			laedt = false;
			if (datei) datei.value = '';
		}
	}
</script>

<span class="foto-rahmen">
	{#if aenderbar}
		<button
			type="button"
			class="foto"
			class:leer={!adresse || kaputt}
			style:--g="{groesse}px"
			aria-label={foto ? 'Foto ändern' : 'Foto aufnehmen'}
			disabled={laedt}
			onclick={() => datei?.click()}
		>
			{#if adresse && !kaputt}
				<img src={adresse} alt="" loading="lazy" decoding="async" onerror={() => (kaputt = true)} />
			{:else}
				<Symbol name="foto" groesse="{Math.max(16, Math.round(groesse * 0.4))}px" />
			{/if}
			{#if laedt}<span class="laedt" aria-hidden="true"></span>{/if}
		</button>
		<input bind:this={datei} type="file" accept="image/*" hidden onchange={gewaehlt} />
	{:else}
		<span class="foto" class:leer={!adresse || kaputt} style:--g="{groesse}px" aria-hidden="true">
			{#if adresse && !kaputt}
				<img src={adresse} alt="" loading="lazy" decoding="async" onerror={() => (kaputt = true)} />
			{:else}
				<Symbol name="foto" groesse="{Math.max(14, Math.round(groesse * 0.4))}px" />
			{/if}
		</span>
	{/if}
	{#if fehler}
		<span class="unter fehler" role="alert">{fehler}</span>
	{:else if quelle_zeigen && foto?.quelle === 'off' && !kaputt}
		<span class="unter">Foto: Open Food Facts</span>
	{/if}
</span>

<style>
	.foto-rahmen {
		display: inline-flex;
		flex-direction: column;
		align-items: center;
		gap: 4px;
		flex: 0 0 auto;
	}
	.foto {
		position: relative;
		display: flex;
		align-items: center;
		justify-content: center;
		width: var(--g);
		height: var(--g);
		border-radius: max(var(--radius-klein), calc(var(--g) * 0.16));
		overflow: hidden;
		background: #fff;
		border: 0.5px solid var(--linie);
		color: var(--text-zweit);
		padding: 0;
		font: inherit;
	}
	button.foto {
		cursor: pointer;
	}
	.foto.leer {
		background: var(--flaeche-tief);
	}
	button.foto.leer {
		border: 1px dashed var(--linie-stark, var(--text-zweit));
	}
	img {
		width: 100%;
		height: 100%;
		object-fit: contain;
	}
	.laedt {
		position: absolute;
		inset: 0;
		background: color-mix(in srgb, var(--flaeche) 60%, transparent);
	}
	.unter {
		font-size: var(--fussnote);
		color: var(--text-zweit);
		white-space: nowrap;
	}
	.fehler {
		color: var(--schwere-kritisch);
		white-space: normal;
		text-align: center;
	}
</style>
