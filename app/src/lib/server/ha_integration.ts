import { schluessel_ausstellen } from './api_schluessel';
import { Fachfehler } from './fehler';
import { kopplung } from './ha_kopplung';

export const integration = kopplung('styr', async (von) => {
	try {
		return (await schluessel_ausstellen(von, 'Home Assistant', 'haushalt')).klartext;
	} catch (e) {
		if (e instanceof Fachfehler) return null;
		throw e;
	}
});
