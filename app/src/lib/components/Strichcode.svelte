<script lang="ts">
	/**
	 * Ein echter Strichcode zum Ausdrucken (2026-12-06, styr-intern #67). Die
	 * Balken kommen aus lib/strichcode.ts, Breite in Millimetern je Modul:
	 * 0,33 mm liest jeder Scanner vom Laserdrucker, schmaler nur, wenn es
	 * eng wird. Schwarz auf Weiß, auch im dunklen Modus.
	 */
	import type { Strichbild } from '#lib/strichcode';

	let {
		bild,
		modul_mm = 0.33,
		hoehe_mm = 14,
		beschriftung
	}: { bild: Strichbild; modul_mm?: number; hoehe_mm?: number; beschriftung: string } = $props();
</script>

<svg
	viewBox="0 0 {bild.module} 100"
	preserveAspectRatio="none"
	style="width: {bild.module * modul_mm}mm; height: {hoehe_mm}mm"
	role="img"
	aria-label={beschriftung}
>
	<rect x="0" y="0" width={bild.module} height="100" fill="#fff" />
	{#each bild.balken as b, i (i)}
		<rect x={b.x} y="0" width={b.breite} height="100" fill="#000" shape-rendering="crispEdges" />
	{/each}
</svg>

<style>
	svg {
		display: block;
		max-width: 100%;
	}
</style>
