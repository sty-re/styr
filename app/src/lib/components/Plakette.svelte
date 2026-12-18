<script lang="ts">
	/**
	 * Rundes Bild des Benutzers mit Rueckfall auf die Initiale.
	 *
	 * Das Bild liefert Styr selbst aus (/benutzerbild/[id]): selbst
	 * hochgeladen oder vom OIDC-Anbieter abgeglichen. Wer keins hat,
	 * bekommt die Initiale – das ist der Normalfall, nicht die Ausnahme.
	 * Laedt das Bild nicht, faellt die Anzeige im Browser still auf die
	 * Initiale zurueck, statt ein kaputtes Bild zu zeigen.
	 */
	import { pfad } from '#lib/pfad';

	let {
		anzeigename,
		bildUrl = null,
		farbe = null,
		groesse = 36
	}: {
		anzeigename?: string;
		bildUrl?: string | null;
		/**
		 * Die eigene Farbe aus `benutzer.farbe`. Sie trennt an einer
		 * Zeile die Personen, bevor man den Namen gelesen hat.
		 * Fehlt sie, bleibt es der Akzent.
		 *
		 * Die Schrift der Initiale richtet sich nach der Helligkeit der
		 * Farbe, siehe `initialenfarbe()` – so bleibt der Kontrast
		 * erhalten, egal welche Farbe in `benutzer.farbe` steht. Eine
		 * eigene Farbe wird nicht beim Anbieter gepflegt, sondern von Hand
		 * gesetzt; die Vorgabe im Datenmodell ist der Akzent selbst.
		 */
		farbe?: string | null;
		groesse?: number;
	} = $props();

	/**
	 * Die gescheiterte Adresse statt eines blossen Schalters: So greift
	 * der Rueckfall nur fuer genau dieses Bild, und ein spaeter
	 * getauschtes wird wieder versucht – ohne eigenes Zuruecksetzen.
	 */
	let gescheitert = $state<string | null>(null);

	const initiale = $derived((anzeigename ?? '?').trim().charAt(0).toUpperCase() || '?');
	const zeige_bild = $derived(Boolean(bildUrl) && gescheitert !== bildUrl);

	/**
	 * Hell oder dunkel schreiben? Zwei typische Personenfarben sind
	 * Gruen `#2f9e44` und Rot `#d13438`. Weiss auf dem Gruen
	 * waere 3,4:1 und damit unter der Grenze; dasselbe Weiss auf dem Rot
	 * ist 4,9:1. Deshalb entscheidet nicht eine feste Farbe, sondern die
	 * Helligkeit.
	 *
	 * Gerechnet wird die relative Leuchtdichte nach WCAG. Oberhalb von
	 * 0,205 traegt Dunkel den besseren Kontrast, darunter Weiss – genau
	 * der Punkt, an dem beide gleich gut sind. Das Gruen liegt bei
	 * 0,256 und bekommt eine dunkle Initiale (4,9:1), das Rot bei 0,163
	 * und behaelt Weiss.
	 *
	 * accessibility.md > Color and effects: "Aim for a minimum contrast
	 * ratio of 4.5:1 for most text."
	 */
	function initialenfarbe(hex: string | null): string | null {
		if (!hex) return null;
		const roh = hex.trim().replace('#', '');
		const voll =
			roh.length === 3
				? roh
						.split('')
						.map((z) => z + z)
						.join('')
				: roh;
		if (!/^[0-9a-fA-F]{6}$/.test(voll)) return null;

		const kanal = (i: number) => {
			const anteil = parseInt(voll.slice(i, i + 2), 16) / 255;
			return anteil <= 0.03928 ? anteil / 12.92 : ((anteil + 0.055) / 1.055) ** 2.4;
		};
		const leuchtdichte = 0.2126 * kanal(0) + 0.7152 * kanal(2) + 0.0722 * kanal(4);

		return leuchtdichte > 0.205 ? '#1c1c1e' : '#ffffff';
	}

	/** Ohne eigene Farbe bleibt es beim Akzent und seinem Gegenstueck. */
	const schrift = $derived(initialenfarbe(farbe) ?? 'var(--text-auf-akzent)');
</script>

<span
	class="plakette"
	style="--mass: {groesse}px; --grund: {farbe ?? 'var(--akzent)'}; --schrift-auf-grund: {schrift}"
>
	{#if zeige_bild}
		<img src={bildUrl ? pfad(bildUrl) : undefined} alt="" onerror={() => (gescheitert = bildUrl ?? null)} />
	{:else}
		<!-- Die Initiale ist Bild, kein Text: Sie steht für das fehlende
		     Foto (das selbst alt="" hat). Deshalb aus CSS statt als
		     Textknoten – sonst gehört ein sichtbares „J“ zum Namen jedes
		     Links, der die Plakette trägt (#UX-2, WCAG 2.5.3). -->
		<span class="initiale" aria-hidden="true" data-initiale={initiale}></span>
	{/if}
</span>

<style>
	.plakette {
		display: grid;
		place-items: center;
		width: var(--mass);
		height: var(--mass);
		border-radius: var(--radius-rund);
		background: var(--grund, var(--akzent));
		overflow: hidden;
		/* Vor hellem Bild auf heller Flaeche: eine Haarlinie als Abgrenzung. */
		box-shadow: inset 0 0 0 0.5px rgb(0 0 0 / 0.08);
	}

	img {
		width: 100%;
		height: 100%;
		/* Die Bilder sind quadratisch, aber darauf verlassen wir uns nicht. */
		object-fit: cover;
		display: block;
	}

	.initiale {
		color: var(--schrift-auf-grund, var(--text-auf-akzent));
		font-size: calc(var(--mass) * 0.42);
		font-weight: 600;
		line-height: 1;
	}

	/* „/ ""“ ist der Alternativtext des Inhalts: leer, wie beim Foto. */
	.initiale::before {
		content: attr(data-initiale);
		content: attr(data-initiale) / '';
	}
</style>
