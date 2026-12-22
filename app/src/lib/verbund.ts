/** Verbindung zu Pleje: Adresse und Prüfergebnis, rein und getestet (lib/server/verbund.ts). */

/** „pleje.example.net/geraete“ → „https://pleje.example.net“; null, wenn es keine Adresse ist. */
export function adresse_glatt(roh: string): string | null {
	const t = roh.trim();
	if (!t || /\s/.test(t)) return null;
	try {
		const u = new URL(/^[a-z][a-z0-9+.-]*:\/\//i.test(t) ? t : `https://${t}`);
		return (u.protocol === 'https:' || u.protocol === 'http:') && u.hostname && !u.username && !u.password ? u.origin : null;
	} catch {
		return null;
	}
}

export type PlejeInfo = {
	version: string | null;
	instanz_id: string;
	/** Adresse für Browser; leer, wenn Pleje nur in Home Assistant läuft. */
	link: string | null;
	/** Seite in Home Assistant, wenn Pleje dort als App läuft. */
	ha_pfad: string | null;
};

const text = (w: unknown) => (typeof w === 'string' && w ? w : null);

/** Was eine Antwort von Plejes `/api/v1/info` heißt: die Angaben oder ein Satz, woran es liegt. */
export function pleje_deuten(status: number, daten: unknown): { info: PlejeInfo } | { fehler: string } {
	if (status === 401) return { fehler: 'Pleje kennt diesen Schlüssel nicht.' };
	if (status >= 300 && status < 400) return { fehler: 'Die Adresse leitet weiter. Bitte die Adresse von Pleje selbst angeben.' };
	if (status >= 500) return { fehler: `Pleje meldet einen Fehler (${status}).` };
	const d = daten && typeof daten === 'object' ? (daten as Record<string, unknown>) : null;
	if (status !== 200 || d?.app !== 'pleje' || typeof d.instanz_id !== 'string') return { fehler: 'Unter dieser Adresse antwortet kein Pleje.' };
	const link = text(d.link);
	const ha_pfad = text(d.ha_pfad);
	return {
		info: {
			version: text(d.version),
			instanz_id: d.instanz_id,
			// Beides landet in einem Link: nur, was wirklich einer ist.
			link: link ? adresse_glatt(link) : null,
			ha_pfad: ha_pfad && /^\/hassio\/ingress\/[a-z0-9_-]+$/i.test(ha_pfad) ? ha_pfad : null
		}
	};
}
