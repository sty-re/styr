/** Aufnehmen über die Befehle, wie im Terminal und von Assistenten (befehle/aufnahme.ts). */
import { beforeEach, expect, it } from 'vitest';
import { schluessel_ausstellen } from '#lib/server/api_schluessel';
import { aufnahme_vergessen } from '#lib/server/aufnahme';
import { bremse_leeren } from '#lib/server/befehle';
import { waage_vergessen } from '#lib/server/waage';
import { waagen_setzen } from '#lib/server/waage_geraet';
import { befehl, geht, gezeigt, person, PNG } from './befehle_weg';
import { leeren, rezept_aus_text } from './hilfe';

beforeEach(async () => {
	await leeren();
	aufnahme_vergessen();
	waage_vergessen();
	bremse_leeren();
	// Aufnehmen geht auch ganz ohne Waage.
	waagen_setzen(false);
});

const schluessel = async () => (await schluessel_ausstellen((await person('anna')).id, 'Test', 'alles')).klartext;

it('nimmt ein Rezept auf, vom ersten Wiegen bis „Fertig“', async () => {
	const t = await schluessel();
	expect(await geht(t, 'aufnahme.zeigen')).toEqual({ aufnahme: null });
	expect((await befehl(t, 'aufnahme.beenden')).status).toBe(404);
	await geht(t, 'aufnahme.beginnen');
	expect((await befehl(t, 'aufnahme.wiegen')).status).toBe(409);
	await geht(t, 'aufnahme.wiegen', { g: 503 });
	await geht(t, 'aufnahme.zutat_aendern', { zutat: 'Zutat 1', name: 'Hackfleisch' });
	await geht(t, 'aufnahme.verb', { verb: 'Anbraten' });
	await geht(t, 'aufnahme.zutat_dazu', { eingabe: '2 EL Olivenöl' });
	await geht(t, 'aufnahme.zutat_dazu', { eingabe: 'Zimt' });
	expect(await geht(t, 'aufnahme.zurueck')).toMatchObject({ was: 'Zimt' });
	await geht(t, 'aufnahme.foto', { bild: PNG.toString('base64') });
	await geht(t, 'aufnahme.schritt_fertig');
	await geht(t, 'aufnahme.verb', { verb: 'Köcheln' });
	await geht(t, 'aufnahme.schritt_aendern', { schritt: '2', text: 'Leise köcheln lassen.', dauer_minuten: 45 });
	await geht(t, 'aufnahme.vorschlaege', { g: 500 });
	await geht(t, 'aufnahme.liste');
	const { aufnahme, gemessen } = await geht(t, 'aufnahme.beenden');
	expect(aufnahme.schritte).toMatchObject([
		{ text: 'Hackfleisch und Olivenöl anbraten.', foto: true, zutaten: [{ menge: 503 }, { menge: 2, einheit: 'EL' }] },
		{ text: 'Leise köcheln lassen.', dauer_s: 2700 }
	]);
	expect(gemessen).toMatchObject([{ name: 'Hackfleisch', genau: 503, rund: 500 }]);
	expect(gezeigt['aufnahme.beenden']).toContain('503 g | 500 g');
	await geht(t, 'aufnahme.runden', { runden: false, zutat: 'Hackfleisch' });
	expect(await geht(t, 'aufnahme.fertig', { titel: 'Ragù', portionen: 4 })).toMatchObject({ rezept: { titel: 'Ragù' } });
	expect((await geht(t, 'rezepte.zeigen', { rezept: 'Ragù' })).rezept.zutaten).toMatchObject([{ name: 'Hackfleisch', menge: 503 }, { name: 'Olivenöl', menge: 2 }]);
});

it('kocht ein Rezept nach und übernimmt nur Gewähltes', async () => {
	const t = await schluessel();
	await rezept_aus_text({ titel: 'Pfannkuchen', zutaten: ['250 g Mehl', '2 Eier'], anleitung: 'Mehl und Eier verrühren. In der Pfanne backen.' });
	await geht(t, 'aufnahme.beginnen', { rezept: 'Pfannkuchen' });
	await geht(t, 'aufnahme.wiegen', { g: 300, name: 'Mehl' });
	await geht(t, 'aufnahme.zutat_dazu', { eingabe: '3 Eier' });
	await geht(t, 'aufnahme.schritt_beginnen', { schritt: '2' });
	await geht(t, 'aufnahme.beenden');
	const { aufnahme } = await geht(t, 'aufnahme.zeigen');
	expect(aufnahme.abweichungen.map((x: any) => [x.name, x.alt, x.neu])).toEqual([['Mehl', '250 g', '300 g'], ['Eier', '2', '3']]);
	expect((await befehl(t, 'aufnahme.runden', { runden: true })).status).toBe(409);
	expect(gezeigt['aufnahme.zeigen']).toContain(aufnahme.stand);
	expect((await befehl(t, 'aufnahme.uebernehmen', { stand: 'von gestern' })).status).toBe(409);
	await geht(t, 'aufnahme.uebernehmen', { mit: [aufnahme.abweichungen[0].id], stand: aufnahme.stand });
	expect((await geht(t, 'rezepte.zeigen', { rezept: 'Pfannkuchen' })).rezept.zutaten).toMatchObject([{ menge: 300 }, { menge: 2 }]);

	await geht(t, 'aufnahme.beginnen', { rezept: 'Pfannkuchen' });
	await geht(t, 'aufnahme.entfernen', { schritt: '2' });
	expect((await befehl(t, 'aufnahme.verwerfen', { aufnahme: 'Pfannkuchen', nur_leer: true })).status).toBe(409);
	await geht(t, 'aufnahme.verwerfen', { aufnahme: 'Pfannkuchen' });
	expect((await geht(t, 'rezepte.liste')).rezepte).toHaveLength(1);
});
