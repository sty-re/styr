/**
 * Über Nacht offen geblieben (2026-12-13): Kommt jemand am nächsten Tag
 * zurück, zeigen Heute und Essen sonst noch gestern. Gehört an
 * `visibilitychange`, mit dem Tag, den der Server genannt hat. Bleibt die
 * Seite über Mitternacht zu sehen, merkt es lib/live.ts.
 */
import { aufgewacht } from './nachlesen';
import { heute_als_text } from './termine';

export function nach_tageswechsel_laden(gezeigt: string) {
	if (document.visibilityState === 'visible' && heute_als_text() !== gezeigt) void aufgewacht();
}
