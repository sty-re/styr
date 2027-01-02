<script lang="ts">
	import { statusmeldung } from '#lib/statusmeldung';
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
	import { stand_zeit } from '#lib/stand_zeit';
	import { aus_dem_speicher, stand, verbindung } from '#lib/verbindung.svelte';
	import { wartende } from '#lib/warteschlange.svelte';

	const wartend = $derived(wartende());
	const ohne = $derived(verbindung.offline || verbindung.getrennt || aus_dem_speicher());

	const text = $derived.by(() => {
		const haken = wartend === 1 ? '1 Haken wartet' : `${wartend} Haken warten`;
		const seit = stand();
		if (ohne) return ['Ohne Verbindung', seit && `Stand ${stand_zeit(seit)}`, wartend > 0 && haken].filter(Boolean).join(' · ');
		if (wartend > 0) return `${haken} auf die Verbindung`;
		return null;
	});
</script>

{#if text}
	<p class="verbindung" use:statusmeldung>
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
		border-radius: var(--radius-innen);
		background: var(--schwere-warnung-leise);
		color: var(--schwere-warnung);
		font-size: var(--fussnote);
		font-weight: 500;
	}
</style>
