/**
 * Ist das eine UUID? Postgres lehnt alles andere in einer UUID-Spalte
 * mit einem Fehler 500 ab; eine kaputte Adresse soll aber „gibt es
 * nicht“ heißen (2026-12-06, styr-intern #23).
 */
export const ist_uuid = (id: string) =>
	/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id);

/**
 * Eine neue UUID (Version 4). Immer diese Funktion in allem, was im
 * Browser läuft: `crypto.randomUUID` gibt es dort nur über https oder auf
 * dem eigenen Rechner, viele betreiben Styr aber im Heimnetz über http.
 * `getRandomValues` gibt es überall.
 */
export function neue_id(): string {
	if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
	const b = crypto.getRandomValues(new Uint8Array(16));
	b[6] = (b[6] & 0x0f) | 0x40;
	b[8] = (b[8] & 0x3f) | 0x80;
	const h = [...b].map((x) => x.toString(16).padStart(2, '0')).join('');
	return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}
