/** Von wann etwas ist, so kurz wie eindeutig: „14:32“, „gestern 21:05“, „3.12., 18:40“. Für „Stand …“, wenn die Verbindung fehlt. */
export function stand_zeit(d: Date, jetzt = new Date()): string {
	const uhr = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
	if (d.toDateString() === jetzt.toDateString()) return uhr;
	const gestern = new Date(jetzt);
	gestern.setDate(jetzt.getDate() - 1);
	if (d.toDateString() === gestern.toDateString()) return `gestern ${uhr}`;
	return `${d.getDate()}.${d.getMonth() + 1}., ${uhr}`;
}
