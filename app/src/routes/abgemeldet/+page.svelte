<script lang="ts">
	/**
	 * Nach dem Abmelden (styr-intern #51). Eine Seite mit einem Knopf statt
	 * gleich der Anmeldung: Mit OIDC allein leitet /anmelden direkt zum
	 * Anbieter, und solange der die Person kennt, wäre sie ohne Rückfrage
	 * wieder drin.
	 */
	import Seite from '#lib/components/Seite.svelte';
	import Symbol from '#lib/components/Symbol.svelte';
	import { pfad } from '#lib/pfad';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<svelte:head><title>Abgemeldet – Styr</title></svelte:head>

<Seite>
	<div class="abgemeldet">
		<Symbol name="person" groesse="2.4em" />
		<h1>Abgemeldet</h1>
		<p>
			<!-- Leerraum am Anfang eines {#if} schneidet Svelte weg, deshalb steht er davor. -->
			Styr ist auf diesem Gerät abgemeldet.
			{#if data.mitteilungen}Mitteilungen kommen hier nicht mehr an.{/if}
		</p>
		<div class="wege">
			<!-- /anmelden leitet mit OIDC allein gleich zum Anbieter weiter. -->
			<a class="haupt" href={pfad('/anmelden')} data-sveltekit-reload>Anmelden</a>
		</div>
	</div>
</Seite>

<style>
	.abgemeldet {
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

	h1 {
		font-size: var(--titel-3);
		font-weight: 600;
		color: var(--text);
		margin-top: var(--raum-2);
	}

	p {
		font-size: var(--unterzeile);
		color: var(--text-zweit);
		max-width: 26rem;
	}

	.wege {
		margin-top: var(--raum-3);
	}

	.wege a {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-5);
		border-radius: var(--radius-rund);
		background: var(--akzent);
		color: var(--text-auf-akzent);
		font-size: var(--koerper);
		font-weight: 500;
		text-decoration: none;
	}
</style>
