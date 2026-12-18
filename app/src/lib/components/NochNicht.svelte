<script lang="ts">
	/**
	 * tab-bars.md > Best practices: "Don't disable or hide tab bar
	 * buttons, even when their content is unavailable. [...] If a
	 * section is empty, explain why its content is unavailable."
	 */
	import Seite from './Seite.svelte';
	import Seitenkopf from './Seitenkopf.svelte';
	import Symbol from './Symbol.svelte';
	import type { Symbolname } from '#lib/symbole';

	let { titel, symbol, text }: { titel: string; symbol: Symbolname; text: string } = $props();
</script>

<Seite>
	<Seitenkopf {titel} />
	<div class="hinweis">
		<Symbol name={symbol} groesse="2.4em" />
		<p class="kopf">Wird gerade gebaut</p>
		<p class="text">{text}</p>
	</div>
</Seite>

<style>
	.hinweis {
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

	.kopf {
		font-size: var(--titel-3);
		font-weight: 600;
		color: var(--text);
		margin-top: var(--raum-2);
	}

	.text {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		max-width: 26rem;
	}
</style>
