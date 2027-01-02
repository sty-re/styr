<script lang="ts">
	import { ansagen } from '#lib/ansage';
	/** Der Hinweis aus lib/hinweis.svelte.ts, am iPhone über der Tab-Leiste. */
	import { fly } from 'svelte/transition';
	import { hinweis, hinweis_halten, hinweis_weg, type Hinweis } from '#lib/hinweis.svelte';
	import { stelle_halten } from '#lib/stelle';

	const ruhig =
		typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;

	const tun_von = (h: Hinweis | null) => h?.rueckgaengig ?? h?.ansehen ?? h?.nochmal;
	const tun = $derived(tun_von(hinweis.aktuell));
	const knopf = $derived(hinweis.aktuell?.rueckgaengig ? 'Rückgängig' : hinweis.aktuell?.ansehen ? 'Ansehen' : 'Noch einmal');
	/** Der Hinweis, auf den der Finger kam. Löst ihn bis zum Loslassen ein neuer ab, gilt der Tipp trotzdem ihm: Sonst nähme er etwas anderes zurück. */
	let gemeint: Hinweis | null = null;
	async function druecken(e: MouseEvent) {
		// Tastatur und VoiceOver drücken ohne Finger. Am Mac sieht das aus wie ein Klick, deshalb gilt ein Finger nur einmal.
		const h = (e.detail && gemeint) || hinweis.aktuell;
		gemeint = null;
		if (h === hinweis.aktuell) hinweis_weg();
		await tun_von(h)?.();
	}

	/*
	 * Blatt, Aktionsblatt und Kochmodus liegen als `showModal()` in der
	 * obersten Ebene. Der Hinweis lag darunter: Meldete eine Aktion im
	 * Blatt nur über ihn („Keine Verbindung …“), sah man nichts (Issue
	 * styr-intern #41). Als Popover liegt er selbst in der obersten Ebene, und jeder
	 * neue Hinweis holt ihn dort nach vorn – über ein Blatt, das nach ihm
	 * aufging.
	 */
	let platz: HTMLDivElement | undefined = $state();
	const nach_vorn = () => {
		if (typeof platz?.showPopover !== 'function') return;
		if (platz.matches(':popover-open')) platz.hidePopover();
		platz.showPopover();
	};
	$effect(() => {
		if (platz && hinweis.aktuell) nach_vorn();
	});

	/*
	 * Neben einem offenen Blatt ist für den Finger alles tot, auch was davor
	 * liegt: Man sah „Rückgängig“ und tippte ins Leere (2026-12-27). Deshalb
	 * zieht der Hinweis in das oberste Blatt um, noch bevor er erscheint, und
	 * wieder hinaus, sobald es zugeht: Bliebe er bis zum Schluss, verschwände er
	 * mit ihm und blinkte.
	 */
	/** Sein Platz sonst, zwischen Inhalt und Leiste. Am Ende der Seite fände Tab ihn erst nach allen Bereichen. */
	let heim: Comment | undefined;
	/** Unterwegs hinaus (lib/dialog.ts). */
	const geht = (d: HTMLDialogElement) => !d.open || !!d.querySelector(':scope > [inert]');
	function oberstes(): HTMLDialogElement | null {
		const offen = [...document.querySelectorAll<HTMLDialogElement>('dialog:modal')].filter((d) => !geht(d));
		const oben = document.elementFromPoint(innerWidth / 2, innerHeight / 2)?.closest('dialog');
		return (oben && offen.includes(oben) ? oben : offen.at(-1)) ?? null;
	}
	function umziehen() {
		if (!platz) return false;
		if (!heim) platz.before((heim = document.createComment('')));
		const ziel = oberstes();
		if (platz.isConnected && platz.closest('dialog') === ziel) return false;
		if (ziel) ziel.append(platz);
		else heim.after(platz);
		return true;
	}
	$effect.pre(() => {
		if (!hinweis.aktuell || !platz) return;
		umziehen();
		const hier = platz;
		// Manche Blätter verschwinden samt Inhalt, ohne sich zu melden. Deshalb nachsehen.
		const uhr = setInterval(() => {
			const blatt = hier.closest('dialog');
			if ((!hier.isConnected || (blatt && geht(blatt))) && umziehen()) nach_vorn();
			// Ging erst nach ihm ein Blatt auf, liegt er darunter und wartet. Darüber verdeckte er dessen Knöpfe.
			hinweis_halten(!!knopf_hier?.matches(':hover') || oberstes() !== hier.closest('dialog'));
		}, 100);
		return () => clearInterval(uhr);
	});

	/* Geht der Knopf oder kommt der eines anderen Hinweises, gilt dort einen Augenblick lang kein Tipp. Noch vor der Änderung, danach steht er nicht mehr da. */
	let knopf_hier: HTMLButtonElement | undefined = $state();
	$effect.pre(() => {
		if (!hinweis.aktuell) return;
		return () => stelle_halten(knopf_hier, platz);
	});

	/* Nicht über `aria-live`: Da bliebe derselbe Hinweis beim zweiten Mal stumm, etwa „Keine Verbindung“. */
	$effect(() => {
		const h = hinweis.aktuell;
		// Ohne Punkt läse sich „Rückgängig“ in einem Zug mit.
		if (h) ansagen(tun ? `${h.text.replace(/[^.!?…]$/, '$&.')} ${knopf}` : h.text);
	});
</script>

<div class="platz" popover="manual" bind:this={platz}>
	{#if hinweis.aktuell}
		<div
			class="hinweis"
			role="group"
			aria-label="Hinweis"
			transition:fly={{ y: ruhig ? 0 : 24, duration: ruhig ? 0 : 200 }}
		>
			<span>{hinweis.aktuell.text}</span>
			{#if tun}
				<button type="button" bind:this={knopf_hier} onpointerdown={() => ((gemeint = hinweis.aktuell), hinweis_halten(true))} onclick={druecken}>{knopf}</button>
			{/if}
		</div>
	{/if}
</div>

<style>
	.platz {
		position: fixed;
		inset: auto 0 calc(var(--raum-5) + env(safe-area-inset-bottom)) 0;
		/* Was der Browser einem Popover mitgibt, gilt hier nicht. */
		width: auto;
		height: auto;
		margin: 0;
		border: 0;
		background: transparent;
		color: inherit;
		overflow: visible;
		z-index: 30;
		display: flex;
		justify-content: center;
		pointer-events: none;
		padding: 0 var(--raum-4);
	}

	@media (width < 768px), (height < 500px) {
		.platz {
			/* Über der Tab-Kapsel (2026-12-10, app.css). */
			bottom: calc(var(--kapsel-unten) + var(--kapsel-hoehe) + var(--raum-3));
		}
	}

	/* Am iPad und Mac unten mittig, rechts neben der Seitenleiste
	   (routes/+layout.svelte). */
	@media (min-width: 768px) and (min-height: 500px) {
		.platz {
			left: var(--seitenleiste-platz, 0px);
		}
	}

	/* Immer dunkel, in beiden Erscheinungen – wie die Hinweise von iOS.
	   Die Rückgängig-Farbe ist das helle Petrol, 7,7:1 auf #2c2c2e. */
	.hinweis {
		pointer-events: auto;
		display: flex;
		align-items: center;
		gap: var(--raum-4);
		max-width: 30rem;
		padding: var(--raum-2) var(--raum-3) var(--raum-2) 20px;
		/* Kapsel wie die Leiste darunter; mit mehr Text bleibt die Rundung stehen. */
		border-radius: 30px;
		background: #2c2c2e;
		color: #fff;
		font-size: var(--unterzeile);
		box-shadow: 0 4px 16px rgb(0 0 0 / 0.25);
	}

	.hinweis span {
		flex: 1;
	}

	/* Ohne Knopf ist rechts so viel Luft wie links. */
	.hinweis span:only-child {
		margin-right: var(--raum-2);
	}

	button {
		min-height: var(--treffflaeche);
		padding: 0 var(--raum-2);
		background: none;
		border: none;
		color: #6ccfdd;
		font: inherit;
		font-weight: 600;
		cursor: pointer;
	}
</style>
