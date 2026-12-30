import { ohne_zugang, woran } from './woran';

/**
 * Fehler fürs Log. Scheitert eine Abfrage, schreibt Drizzle ihre Werte in
 * die Meldung („Failed query: … params: …“), und darunter kann der Schlüssel
 * einer anderen App sein oder ein Refresh-Token. Hier bleibt davon nur, was
 * man zum Suchen braucht: die Abfrage, die Ursache und die Stelle im Code.
 */
type Abfragefehler = Error & { query: string; params: unknown[]; cause?: unknown };

const ist_abfragefehler = (e: unknown): e is Abfragefehler => e instanceof Error && typeof (e as Abfragefehler).query === 'string' && 'params' in e;

export function fuers_log(e: unknown): string {
	if (!(e instanceof Error)) return String(e);
	if (!ist_abfragefehler(e)) return ohne_zugang(e.stack ?? e.message);
	const ursache = e.cause instanceof Error ? e.cause.message || (e.cause as { code?: string }).code || e.cause.name : 'ohne Angabe';
	const wo = (e.stack ?? '').split('\n').filter((z) => /^\s+at /.test(z)).slice(0, 6);
	return [`Datenbank: ${ursache}`, `    Abfrage: ${e.query.slice(0, 200)}`, ...wo].join('\n');
}

/** Einzeilig, für „… fehlgeschlagen: <Grund>“. */
export const grund = (e: unknown): string => (ist_abfragefehler(e) ? fuers_log(e).split('\n')[0] : woran(e));
