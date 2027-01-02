<script lang="ts">
	import { dort_oeffnen } from '#lib/adresse';
	import { falsche_adresse } from '#lib/ha_app';

	/**
	 * Steht Styr unter einer anderen Adresse als der, unter der es
	 * aufgerufen wird (ORIGIN fehlt oder ist falsch), lehnt SvelteKit
	 * jedes Formular mit 403 ab, schon beim ersten Konto. Der Server
	 * schreibt seine Adresse in <html data-adresse>; weicht der Browser
	 * ab, sagt dieser Hinweis, welche Zeile fehlt und wohin sie gehört.
	 * Läuft Styr als App in Home Assistant (<html data-ha-app>), gibt es
	 * keine .env: Dann nennt er die Option der App.
	 * Steht auf den Seiten vor der Anmeldung und auf der Fehlerseite,
	 * auf der ein abgelehntes Formular landet. Ohne Abweichung nichts.
	 */
	let falsch = $state<{ erwartet: string; hier: string; ha_app?: string } | null>(null);
	$effect(() => {
		const { adresse: erwartet, haApp: ha_app } = document.documentElement.dataset;
		if (erwartet && !erwartet.startsWith('%') && erwartet !== location.origin) {
			falsch = { erwartet, hier: location.origin, ha_app };
		}
	});
</script>

{#if falsch}
	<p class="warnung" role="alert">
		{#if falsch.ha_app !== 'ohne-adresse' && dort_oeffnen(falsch.erwartet, falsch.hier)}
			Styr ist auf {falsch.erwartet} eingestellt, du hast {falsch.hier} geöffnet. Unter dieser Adresse
			klappt das Anmelden nicht. Öffne stattdessen <a href={falsch.erwartet}>{falsch.erwartet}</a>.
		{:else if falsch.ha_app}
			{falsche_adresse(falsch.hier, falsch.ha_app === 'mit-adresse' ? falsch.erwartet : null)}
		{:else}
			Styr ist auf {falsch.erwartet} eingestellt, du hast {falsch.hier} geöffnet. Unter dieser Adresse
			klappt das Anmelden nicht. Trag <code>ORIGIN={falsch.hier}</code> in die .env neben der
			docker-compose.yml ein und starte Styr mit <code>docker compose up -d</code> neu.
		{/if}
	</p>
{/if}

<style>
	.warnung {
		font-size: var(--unterzeile);
		color: var(--schwere-warnung);
		max-width: 26rem;
		overflow-wrap: anywhere;
	}
</style>
