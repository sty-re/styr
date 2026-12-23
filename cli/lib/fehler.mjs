/** Exit-Codes, auch in docs/mcp-cli.md. */
export const ABGELEHNT = 1;
export const AUFRUF = 2;
export const ANMELDUNG = 3;
export const FEHLT = 4;
export const NETZ = 5;

/** Ein Fehler mit einem Satz für den Menschen und dem Exit-Code. */
export class Abbruch extends Error {
	constructor(satz, code = ABGELEHNT, daten = {}) {
		super(satz);
		this.code = code;
		this.daten = daten;
	}
}

/** HTTP-Status → Exit-Code. */
export const code_von = (status) =>
	status === 401 || status === 403 ? ANMELDUNG : status === 404 || status === 410 ? FEHLT : status >= 500 ? NETZ : ABGELEHNT;
