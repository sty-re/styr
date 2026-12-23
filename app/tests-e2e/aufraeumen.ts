/**
 * Nach dem Lauf, nur unter Windows: den Testserver sicher beenden.
 *
 * Playwright beendet den Server aus `webServer` unter Windows mit
 * `taskkill /T`, also entlang der Elternkette. Das `exec` in
 * werkzeuge/e2e-server.sh reißt diese Kette in Git-Bash ab: pglite-server
 * und Vite laufen weiter, halten die Ports 5177 und 54339 und die Ausgabe
 * offen, und Playwright wartet ewig auf das Ende, ebenso der nachgebaute
 * Anbieter auf 11577. Deshalb hier beenden, was auf den Ports lauscht. Unter Linux und macOS beendet
 * Playwright die ganze Prozessgruppe, dort ist nichts zu tun.
 */
import { execFileSync } from 'node:child_process';

const PORTS = [process.env.E2E_PORT ?? '5177', process.env.E2E_DB_PORT ?? '54339', process.env.E2E_KI_PORT ?? '11577'];

export default function aufraeumen() {
	if (process.platform !== 'win32') return;
	const pids = new Set<string>();
	for (const zeile of execFileSync('netstat', ['-ano', '-p', 'tcp'], { encoding: 'utf8' }).split(/\r?\n/)) {
		// Proto, lokale Adresse, Gegenstelle, Zustand (je nach Sprache), PID
		const [, lokal, gegen, , pid] = zeile.trim().split(/\s+/);
		const port = lokal?.match(/^127\.0\.0\.1:(\d+)$/)?.[1];
		if (port && PORTS.includes(port) && gegen === '0.0.0.0:0' && pid) pids.add(pid);
	}
	for (const pid of pids) {
		try {
			execFileSync('taskkill', ['/pid', pid, '/T', '/F'], { stdio: 'ignore' });
		} catch {
			// Schon beendet.
		}
	}
}
