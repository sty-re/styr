<script lang="ts">
	/**
	 * „Ohne Verbindung · Stand 14:32“ unter dem großen Titel
	 * (2026-12-05, Offline-Mittelweg).
	 *
	 * Die Falle eines Offline-Speichers ist eine alte Liste, die wie eine
	 * frische aussieht. Deshalb steht, sobald die Verbindung fehlt oder
	 * die Seite aus dem Speicher kam, immer dabei, von wann sie ist –
	 * und ob Haken auf das Netz warten. feedback.md: Status gehört in die
	 * Oberfläche, nicht in einen Dialog.
	 */
	import Symbol from './Symbol.svelte';
	import { page } from '$app/state';
	import { verbindung } from '#lib/verbindung.svelte';
	import { warteschlange } from '#lib/warteschlange.svelte';

	const wartend = $derived(warteschlange.eintraege.length);
	const ohne = $derived(verbindung.offline || verbindung.zwischenspeicher !== null);

	function zeit(d: Date): string {
		const uhr = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
		const heute = new Date();
		if (d.toDateString() === heute.toDateString()) return uhr;
		const gestern = new Date(heute);
		gestern.setDate(heute.getDate() - 1);
		if (d.toDateString() === gestern.toDateString()) return `gestern ${uhr}`;
		return `${d.getDate()}.${d.getMonth() + 1}., ${uhr}`;
	}

	const stand = $derived.by(() => {
		const roh = verbindung.zwischenspeicher ?? (page.data.stand as number | undefined);
		return roh ? zeit(new Date(roh)) : null;
	});

	const text = $derived.by(() => {
		const haken = wartend === 1 ? '1 Haken wartet' : `${wartend} Haken warten`;
		if (ohne) return ['Ohne Verbindung', stand && `Stand ${stand}`, wartend > 0 && haken].filter(Boolean).join(' · ');
		if (wartend > 0) return `${haken} auf die Verbindung`;
		return null;
	});
</script>

{#if text}
	<p class="verbindung" role="status">
		<Symbol name="ohne-netz" groesse="1.35em" />
		{text}
	</p>
{/if}

<style>
	.verbindung {
		display: inline-flex;
		align-items: center;
		gap: 6px;
		margin-top: var(--raum-2);
		padding: 3px 10px;
		/* Bricht der Text um, bleibt es ein Schild und wird kein Ei. */
		border-radius: 10px;
		background: color-mix(in srgb, var(--signal-knapp) 12%, transparent);
		color: var(--signal-knapp);
		font-size: var(--fussnote);
		font-weight: 500;
	}
</style>
