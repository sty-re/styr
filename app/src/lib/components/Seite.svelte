<script lang="ts">
	/**
	 * Gemeinsamer Rahmen aller Bereiche: Seitenraender, sichere Bereiche,
	 * Hoechstbreite. Vorher stand dasselbe CSS in jeder Seite.
	 *
	 * layout.md > Guides and safe areas: der Inhalt haelt Abstand zu
	 * Kameraleiste und Home-Indikator. `max()` statt einer festen Zahl,
	 * damit im Querformat die Kameraleiste den Inhalt wegschiebt statt
	 * ihn zu verdecken.
	 */
	let { children } = $props();
</script>

<div class="seite">
	{@render children()}
</div>

<style>
	.seite {
		max-width: 44rem;
		margin: 0 auto;
		flex: 1;
		width: 100%;
		display: flex;
		flex-direction: column;
		padding: var(--rand-oben) var(--seitenrand)
			var(--raum-6);
		padding-left: max(var(--seitenrand), env(safe-area-inset-left));
		padding-right: max(var(--seitenrand), env(safe-area-inset-right));
	}
</style>
