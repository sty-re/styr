<script lang="ts">
	/**
	 * Woher das Foto kommt: Kamera, Mediathek, Zwischenablage. Gibt es nur
	 * einen Weg, geht er gleich auf. Verkleinert wird hier, hochgeladen im
	 * Editor (lib/rezept_editor.svelte.ts).
	 */
	import { bild_verkleinern } from '#lib/bild';
	import { hinweis_zeigen } from '#lib/hinweis.svelte';
	import Kontextmenue, { type Eintrag } from '../Kontextmenue.svelte';

	let { onfoto, onweg }: { onfoto: (daten: Blob) => void; /** Ist eins da: es entfernen. */ onweg?: () => void } = $props();

	let anker = $state<DOMRect | null>(null);
	let kamera: HTMLInputElement | undefined = $state();
	let mediathek: HTMLInputElement | undefined = $state();

	export function oeffnen(knopf: Element) {
		if (eintraege.length === 1) eintraege[0].tun();
		else anker = knopf.getBoundingClientRect();
	}

	export async function nehmen(datei: Blob | null | undefined) {
		if (!datei) return;
		try {
			onfoto(await bild_verkleinern(datei as File));
		} catch {
			hinweis_zeigen({ text: 'Dieses Bild lässt sich nicht lesen.' });
		}
	}

	async function einfuegen() {
		try {
			for (const teil of await navigator.clipboard.read()) {
				const typ = teil.types.find((t) => t.startsWith('image/'));
				if (typ) return void nehmen(await teil.getType(typ));
			}
			hinweis_zeigen({ text: 'In der Zwischenablage ist kein Bild.' });
		} catch {
			hinweis_zeigen({ text: 'Der Browser gibt die Zwischenablage nicht frei.' });
		}
	}

	const mit_finger = () => typeof matchMedia !== 'undefined' && matchMedia('(pointer: coarse)').matches;
	const eintraege = $derived.by((): Eintrag[] => {
		const zu = (f: () => void) => () => {
			anker = null;
			f();
		};
		const waehlen = () => mediathek?.click();
		return [
			...(mit_finger()
				? [
						{ text: 'Foto aufnehmen', tun: zu(() => kamera?.click()) },
						{ text: 'Aus der Mediathek', tun: zu(waehlen) }
					]
				: [{ text: 'Datei wählen', tun: zu(waehlen) }]),
			...(typeof navigator !== 'undefined' && typeof navigator.clipboard?.read === 'function' ? [{ text: 'Einfügen', tun: zu(einfuegen) }] : []),
			...(onweg ? [{ text: 'Foto entfernen', zerstoerend: true, tun: zu(onweg) }] : [])
		];
	});

	function gewaehlt(e: Event & { currentTarget: HTMLInputElement }) {
		void nehmen(e.currentTarget.files?.[0]);
		// Dasselbe Foto noch einmal wählen soll auch gehen.
		e.currentTarget.value = '';
	}
</script>

<input bind:this={kamera} class="versteckt" type="file" accept="image/*" capture="environment" onchange={gewaehlt} aria-label="Foto aufnehmen" />
<input bind:this={mediathek} class="versteckt" data-mediathek type="file" accept="image/*" onchange={gewaehlt} aria-label="Foto wählen" />
<Kontextmenue offen={anker !== null} {anker} {eintraege} onschliessen={() => (anker = null)} />
