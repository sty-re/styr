<script lang="ts">
	/**
	 * Fragt vor dem Verlassen der Seite, wenn sonst etwas verloren ginge: Es
	 * ist nicht gesichert, und das Gerät nimmt nichts an. Für Editor und
	 * Aufnahme.
	 */
	import { beforeNavigate, goto } from '$app/navigation';
	import Aktionsblatt from './Aktionsblatt.svelte';

	let { ginge_verloren, trotzdem = $bindable(false) }: { ginge_verloren: () => boolean; /** Es ist gefragt und entschieden. */ trotzdem?: boolean } = $props();

	let ziel = $state<URL | null>(null);
	beforeNavigate(({ type, to, cancel }) => {
		if (trotzdem || !ginge_verloren()) return;
		// Beim Schließen fragt der Browser selbst.
		cancel();
		if (type !== 'leave' && to) ziel = to.url;
	});
	function verlassen() {
		const wohin = ziel!;
		ziel = null;
		trotzdem = true;
		void goto(wohin, { refreshAll: true });
	}
</script>

<Aktionsblatt
	offen={ziel !== null}
	nachricht="Deine letzten Änderungen sind noch nicht gesichert, und auf diesem Gerät ließen sie sich nicht ablegen. Verlässt du die Seite, sind sie weg."
	aktionen={[{ text: 'Trotzdem verlassen', zerstoerend: true, tun: verlassen }]}
	abbrechen_text="Hier bleiben"
	onabbrechen={() => (ziel = null)}
/>
