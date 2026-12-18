/**
 * Ersetzt die Datenbank durch PGlite im Speicher – dieselben
 * Migrationen wie in Betrieb, aber ohne einen laufenden Datenbankserver.
 * Jede Testdatei bekommt ihre eigene, frische Datenbank.
 */
import { vi } from 'vitest';

vi.mock('../src/lib/server/db/index.ts', async () => {
	const { PGlite } = await import('@electric-sql/pglite');
	const { drizzle } = await import('drizzle-orm/pglite');
	const { migrate } = await import('drizzle-orm/pglite/migrator');
	const schema = await import('../src/lib/server/db/schema');
	const db = drizzle(new PGlite(), { schema });
	await migrate(db, { migrationsFolder: './drizzle' });
	return { db, schema, db_schliessen: async () => {} };
});

// Ohne Token spiegelt Styr nicht – die Routen laufen im Test also nie
// nach Home Assistant hinaus. Der Sync selbst wird in sync.test.ts mit
// einem falschen HA geprueft.
vi.mock('../src/lib/server/ha.ts', () => ({ liste_spiegeln: () => {} }));
